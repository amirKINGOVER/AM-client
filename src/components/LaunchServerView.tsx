import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Package,
  Play,
  Plus,
  Send,
  Server,
  Settings,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import type {
  ClientProfile,
  LocalServerStatus,
  ServerInstance,
  ServerSoftware,
  ServerSoftwareInfo,
  ServerSoftwareVersionsResponse,
} from '../types/client.ts';

interface LaunchServerViewProps {
  profile: ClientProfile;
  profiles: ClientProfile[];
  onSelectProfile: (id: string) => Promise<void>;
}

const EXTERNAL_HOSTS = [
  {
    name: 'playit.gg (Recommended Free Tunnel)',
    tag: 'No Port Forwarding',
    description:
      'Expose your localhost server to friends worldwide without touching your router. Works seamlessly with AM CLIENT servers.',
    url: 'https://playit.gg',
    command: 'playit',
  },
  {
    name: 'PlayHosting',
    tag: 'External Hosting',
    description:
      'Export your Server Pack (.zip), upload server.properties and mods/ or plugins/ to PlayHosting, and host 24/7.',
    url: 'https://play.hosting',
    command: null,
  },
  {
    name: 'Aternos',
    tag: 'Free Cloud Host',
    description:
      'Spin up a free Minecraft server online matching your selected software and version.',
    url: 'https://aternos.org',
    command: null,
  },
  {
    name: 'Modrinth Servers',
    tag: 'Modpack Hosting',
    description:
      'One-click Fabric / Quilt / NeoForge hosting built for Modrinth modpacks.',
    url: 'https://modrinth.com/servers',
    command: null,
  },
  {
    name: 'Minehut',
    tag: 'Community Lobby',
    description:
      'Managed cloud hosting for public survival or mini-game servers with easy friend invites.',
    url: 'https://minehut.com',
    command: null,
  },
];

const ACCENT_STYLES: Record<ServerInstance['iconVariant'], string> = {
  emerald: 'from-emerald-500/30 to-teal-500/20 border-emerald-500/30 text-emerald-300',
  cyan: 'from-cyan-500/30 to-blue-500/20 border-cyan-500/30 text-cyan-300',
  violet: 'from-violet-500/30 to-fuchsia-500/20 border-violet-500/30 text-violet-300',
  amber: 'from-amber-500/30 to-orange-500/20 border-amber-500/30 text-amber-300',
};

type ServerSubTab = 'console' | 'mods' | 'settings' | 'hosting';

export const LaunchServerView: React.FC<LaunchServerViewProps> = ({
  profiles,
}) => {
  const [servers, setServers] = useState<ServerInstance[]>([]);
  const [catalog, setCatalog] = useState<ServerSoftwareInfo[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<ServerSubTab>('console');
  const [status, setStatus] = useState<LocalServerStatus | null>(null);

  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [commandInput, setCommandInput] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [importProfileId, setImportProfileId] = useState(profiles[0]?.id || '');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const consoleBoxRef = useRef<HTMLDivElement | null>(null);

  // Settings tab live software version picker
  const [editVersionInfo, setEditVersionInfo] =
    useState<ServerSoftwareVersionsResponse | null>(null);
  const [loadingEditVersions, setLoadingEditVersions] = useState(false);

  // Create Server Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('My Survival Server');
  const [createSoftware, setCreateSoftware] = useState<ServerSoftware>('paper');
  const [createMcVersion, setCreateMcVersion] = useState('1.21.4');
  const [createBuild, setCreateBuild] = useState('latest');
  const [createRam, setCreateRam] = useState(4096);
  const [createPort, setCreatePort] = useState(25565);
  const [createIcon, setCreateIcon] = useState<ServerInstance['iconVariant']>('emerald');
  const [createImportProfileId, setCreateImportProfileId] = useState('');
  const [createEula, setCreateEula] = useState(false);
  const [createVersionInfo, setCreateVersionInfo] =
    useState<ServerSoftwareVersionsResponse | null>(null);
  const [loadingCreateVersions, setLoadingCreateVersions] = useState(false);
  const [creating, setCreating] = useState(false);

  const activeServer = servers.find((s) => s.id === selectedServerId) || null;
  const activeSoftwareInfo = catalog.find((c) => c.id === activeServer?.software);

  const loadInitial = async () => {
    setLoading(true);
    try {
      const [srvList, swCatalog, st] = await Promise.all([
        clientApi.listServers(),
        clientApi.getServerSoftwareCatalog(),
        clientApi.getServerStatus(),
      ]);
      setServers(srvList);
      setCatalog(swCatalog);
      setStatus(st);
      if (srvList.length > 0 && !selectedServerId) {
        setSelectedServerId(srvList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load servers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInitial();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      clientApi
        .getServerStatus()
        .then((st) => setStatus(st))
        .catch(() => {});
    }, 1800);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const box = consoleBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [status?.logs?.length]);

  useEffect(() => {
    if (!createOpen) return;
    let cancelled = false;
    setLoadingCreateVersions(true);
    clientApi
      .getServerSoftwareVersions(createSoftware, createMcVersion)
      .then((res) => {
        if (cancelled) return;
        setCreateVersionInfo(res);
        if (!res.mcVersions.includes(createMcVersion)) {
          setCreateMcVersion(res.selectedMcVersion);
        }
        setCreateBuild(res.builds[0]?.id || 'latest');
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingCreateVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [createOpen, createSoftware, createMcVersion]);

  useEffect(() => {
    if (!activeServer || subTab !== 'settings') return;
    let cancelled = false;
    setLoadingEditVersions(true);
    clientApi
      .getServerSoftwareVersions(activeServer.software, activeServer.mcVersion)
      .then((res) => {
        if (!cancelled) setEditVersionInfo(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingEditVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeServer?.id, activeServer?.software, activeServer?.mcVersion, subTab]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const replaceServerInList = (updated: ServerInstance) => {
    setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const created = await clientApi.createServer({
        name: createName.trim() || `Minecraft ${createMcVersion} Server`,
        software: createSoftware,
        mcVersion: createMcVersion,
        softwareVersion: createBuild || 'latest',
        ramMb: createRam,
        port: createPort,
        iconVariant: createIcon,
        sourceProfileId: createImportProfileId || null,
        eulaAccepted: createEula,
      });
      setServers((prev) => [...prev, created]);
      setSelectedServerId(created.id);
      setCreateOpen(false);
      setSubTab('console');
      setNotice(`Created server "${created.name}" (${created.software.toUpperCase()} ${created.mcVersion}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create server');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteServer = async (srv: ServerInstance) => {
    setError(null);
    setNotice(null);
    try {
      const res = await clientApi.deleteServer(srv.id);
      setServers(res.servers);
      if (selectedServerId === srv.id) {
        setSelectedServerId(res.servers[0]?.id || null);
      }
      setNotice(`Deleted server "${srv.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete server');
    }
  };

  const handleSaveServerPatch = async (
    patch: Parameters<typeof clientApi.updateServer>[1],
    toast = 'Server settings saved.'
  ) => {
    if (!activeServer) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await clientApi.updateServer(activeServer.id, patch);
      replaceServerInList(updated);
      setNotice(toast);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update server');
    } finally {
      setSaving(false);
    }
  };

  const handleStart = async () => {
    if (!activeServer) return;
    setActing(true);
    setError(null);
    setNotice(null);
    try {
      await clientApi.updateServer(activeServer.id, { config: activeServer.config });
      const nextStatus = await clientApi.startDedicatedServer(activeServer.id);
      setStatus(nextStatus);
      if (nextStatus.state === 'error' && nextStatus.error) {
        setError(nextStatus.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start server');
    } finally {
      setActing(false);
    }
  };

  const handleStop = async () => {
    setActing(true);
    setError(null);
    try {
      const nextStatus = await clientApi.stopLocalServer();
      setStatus(nextStatus);
      setNotice('Local server stopped cleanly.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to stop server');
    } finally {
      setActing(false);
    }
  };

  const handleSendCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commandInput.trim()) return;
    setError(null);
    try {
      const nextStatus = await clientApi.sendServerCommand(commandInput.trim());
      setStatus(nextStatus);
      setCommandInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send command');
    }
  };

  const handleImportProfile = async () => {
    if (!activeServer || !importProfileId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await clientApi.importProfileModsToServer(
        activeServer.id,
        importProfileId
      );
      replaceServerInList(res.server);
      setNotice(
        `Imported ${res.copied} server-compatible mod(s) (${res.skipped} client-only/disabled skipped).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import modpack');
    }
  };

  const isRunning =
    status?.state === 'running' ||
    status?.state === 'preparing' ||
    status?.state === 'stopping';
  const isThisServerRunning = isRunning && status?.serverId === activeServer?.id;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Launch Server</h1>
          <p className="text-sm text-slate-400 mt-1">
            Create persistent servers with their own worlds, software (Paper,
            Purpur, Fabric, Quilt, Forge, NeoForge, Vanilla, Folia, Velocity,
            Waterfall), and imported modpacks.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Server
        </button>
      </div>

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

      {/* Dedicated Servers Library Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            My Servers ({servers.length})
          </h2>
        </div>

        {loading ? (
          <div className="text-xs text-slate-400 py-6">Loading servers...</div>
        ) : servers.length === 0 ? (
          <div className="p-8 rounded-xl bg-[#0E1119] border border-dashed border-white/15 text-center space-y-3">
            <Server className="w-8 h-8 text-emerald-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-white">
                Create your first persistent server
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Each server keeps its own world, mods/plugins, software version,
                and settings — switching servers never erases your data.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Server
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {servers.map((srv) => {
              const selected = srv.id === activeServer?.id;
              const running = isRunning && status?.serverId === srv.id;
              return (
                <div
                  key={srv.id}
                  onClick={() => setSelectedServerId(srv.id)}
                  className={`p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    selected
                      ? 'bg-[#121826] border-emerald-500/45 shadow-lg shadow-emerald-950/20'
                      : 'bg-[#0E1119] border-white/8 hover:border-white/18'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-lg bg-gradient-to-br border flex items-center justify-center shrink-0 ${
                        ACCENT_STYLES[srv.iconVariant || 'emerald']
                      }`}
                    >
                      <Server className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                        {running && (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        )}
                        <span className="truncate">{srv.name}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {srv.software.toUpperCase()} {srv.mcVersion} · :
                        {srv.config.port} · {srv.mods.length}{' '}
                        {srv.software === 'paper' ||
                        srv.software === 'purpur' ||
                        srv.software === 'folia'
                          ? 'plugins'
                          : 'mods'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteServer(srv);
                    }}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    aria-label={`Delete ${srv.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Server Workspace */}
      {activeServer && (
        <section className="space-y-4">
          {/* Active Server Action Header */}
          <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold text-white truncate">
                  {activeServer.name}
                </h2>
                <span className="text-xs font-mono text-emerald-300">
                  {activeServer.software.toUpperCase()} ({activeServer.softwareVersion})
                </span>
                <span className="text-xs font-mono text-slate-400">
                  · MC {activeServer.mcVersion}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400">
                <button
                  type="button"
                  onClick={() =>
                    copyText('local', `127.0.0.1:${activeServer.config.port}`)
                  }
                  className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  127.0.0.1:{activeServer.config.port}
                  {copiedKey === 'local' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                {status?.lanAddresses?.[0] && (
                  <span>
                    LAN: {status.lanAddresses[0]}:{activeServer.config.port}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={clientApi.getDedicatedServerExportUrl(activeServer.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                Export Server (.zip)
              </a>

              {isThisServerRunning ? (
                <button
                  type="button"
                  onClick={handleStop}
                  disabled={acting || status?.state === 'stopping'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  {status?.state === 'stopping' ? 'Stopping...' : 'Stop Server'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={
                    acting ||
                    isRunning ||
                    (!activeServer.config.eulaAccepted &&
                      activeServer.software !== 'velocity' &&
                      activeServer.software !== 'waterfall')
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {acting ? 'Starting...' : 'Start Server'}
                </button>
              )}
            </div>
          </div>

          {/* Server Sub-Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'console', label: 'Console', icon: Terminal },
                {
                  id: 'mods',
                  label: `${activeSoftwareInfo?.supportsPlugins ? 'Plugins' : 'Mods / Modpacks'} (${activeServer.mods.length})`,
                  icon: Package,
                },
                { id: 'settings', label: 'Software & Settings', icon: Settings },
                { id: 'hosting', label: 'Tunneling & Hosting', icon: Globe },
              ] as Array<{
                id: ServerSubTab;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }>
            ).map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#121826] border-emerald-500/35 text-white'
                      : 'bg-[#0E1119] border-white/6 text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      active ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Sub-Tab Content */}
          {subTab === 'console' && (
            <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>
                  Status:{' '}
                  <strong className="font-mono text-white capitalize">
                    {isThisServerRunning ? status?.state : 'stopped'}
                  </strong>
                  {!status?.javaAvailable && ' · Java not detected (Export .zip works anywhere)'}
                </span>
                {isRunning && !isThisServerRunning && (
                  <span className="font-mono text-amber-300">
                    Another server running: {status?.profileName}
                  </span>
                )}
              </div>

              <div
                ref={consoleBoxRef}
                className="rounded-lg bg-[#07090D] border border-white/8 p-3.5 font-mono text-xs overflow-y-auto h-[320px] space-y-1"
              >
                {isThisServerRunning || (status?.serverId === activeServer.id && status.logs.length > 0) ? (
                  status.logs.map((entry, idx) => (
                    <div
                      key={`${entry.ts}-${idx}`}
                      className={
                        entry.level === 'error'
                          ? 'text-rose-300'
                          : entry.level === 'warn'
                            ? 'text-amber-300'
                            : entry.level === 'cmd'
                              ? 'text-cyan-300'
                              : 'text-slate-300'
                      }
                    >
                      <span className="text-slate-500 mr-2">[{entry.ts}]</span>
                      {entry.line}
                    </div>
                  ))
                ) : (
                  <div className="text-slate-500 py-14 text-center">
                    Accept the Minecraft EULA in Software &amp; Settings and click{' '}
                    <strong className="text-emerald-400">Start Server</strong>, or
                    export this server as a ready-to-upload <code className="text-cyan-300">.zip</code>.
                  </div>
                )}
              </div>

              <form onSubmit={handleSendCommand} className="flex gap-2">
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  disabled={!isThisServerRunning}
                  placeholder={
                    isThisServerRunning
                      ? 'Send server command (e.g. list, say hi, op Steve)...'
                      : 'Start this server to send commands'
                  }
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isThisServerRunning || !commandInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </div>
          )}

          {subTab === 'mods' && (
            <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/8">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Server Mods &amp; Modpacks
                  </h3>
                  <p className="text-xs text-slate-400">
                    Copy mods from any client modpack/profile into this persistent
                    server without overwriting other servers. Client-only mods
                    (like Sodium/Iris) are skipped automatically.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={importProfileId}
                    onChange={(e) => setImportProfileId(e.target.value)}
                    className="px-2.5 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.mods.length} mods)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleImportProfile}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white cursor-pointer whitespace-nowrap"
                  >
                    Import Modpack
                  </button>
                </div>
              </div>

              {activeServer.mods.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">
                  No mods/plugins added to this server yet. Import one of your
                  modpacks above or drop files into the server&apos;s folder.
                </div>
              ) : (
                <div className="rounded-lg border border-white/8 divide-y divide-white/6 bg-[#080A0F]">
                  {activeServer.mods.map((mod) => (
                    <div
                      key={mod.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div
                          className={`font-medium truncate ${
                            mod.enabled ? 'text-white' : 'text-slate-500 line-through'
                          }`}
                        >
                          {mod.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {mod.fileName}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = await clientApi.toggleServerMod(
                              activeServer.id,
                              mod.id
                            );
                            replaceServerInList(updated);
                          }}
                          className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                            mod.enabled
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                              : 'bg-white/5 text-slate-400 border-white/10'
                          }`}
                        >
                          {mod.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = await clientApi.removeServerMod(
                              activeServer.id,
                              mod.id
                            );
                            replaceServerInList(updated);
                          }}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          aria-label={`Remove ${mod.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'settings' && (
            <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Server Software</label>
                  <select
                    value={activeServer.software}
                    onChange={(e) => {
                      const sw = e.target.value as ServerSoftware;
                      void handleSaveServerPatch(
                        { software: sw, softwareVersion: 'latest' },
                        `Switched software to ${sw.toUpperCase()}.`
                      );
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    {catalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.category})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-400">
                    Minecraft Version
                  </label>
                  <select
                    value={activeServer.mcVersion}
                    onChange={(e) => {
                      void handleSaveServerPatch(
                        { mcVersion: e.target.value, softwareVersion: 'latest' },
                        `Updated Minecraft version to ${e.target.value}.`
                      );
                    }}
                    disabled={loadingEditVersions}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    {(editVersionInfo?.mcVersions || [activeServer.mcVersion]).map(
                      (v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-slate-400">
                    Software Build / Loader Version
                  </label>
                  <select
                    value={activeServer.softwareVersion}
                    onChange={(e) => {
                      void handleSaveServerPatch(
                        { softwareVersion: e.target.value },
                        `Selected build ${e.target.value}.`
                      );
                    }}
                    disabled={loadingEditVersions}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="latest">Latest Recommended</option>
                    {(editVersionInfo?.builds || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editVersionInfo?.note && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
                  {editVersionInfo.note}
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-white/8">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Port</label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={activeServer.config.port}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          port: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">RAM (MB)</label>
                  <input
                    type="number"
                    min={1024}
                    max={32768}
                    step={512}
                    value={activeServer.config.ramMb}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          ramMb: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Max Players</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={activeServer.config.maxPlayers}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          maxPlayers: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">View Distance</label>
                  <input
                    type="number"
                    min={4}
                    max={32}
                    value={activeServer.config.viewDistance}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          viewDistance: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Server MOTD</label>
                  <input
                    type="text"
                    value={activeServer.config.motd}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: { ...activeServer.config, motd: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">
                    Public Address (playit.gg / PlayHosting)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. myworld.gl.joinmc.link"
                    value={activeServer.config.customPublicAddress}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          customPublicAddress: e.target.value,
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-white/8">
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Online Mode (Microsoft Auth)</span>
                  <input
                    type="checkbox"
                    checked={activeServer.config.onlineMode}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          onlineMode: e.target.checked,
                        },
                      })
                    }
                    className="accent-emerald-500"
                  />
                </label>
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Enable PvP</span>
                  <input
                    type="checkbox"
                    checked={activeServer.config.pvp}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: { ...activeServer.config, pvp: e.target.checked },
                      })
                    }
                    className="accent-emerald-500"
                  />
                </label>
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Skip client-only mods on import</span>
                  <input
                    type="checkbox"
                    checked={activeServer.config.skipClientOnlyMods}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          skipClientOnlyMods: e.target.checked,
                        },
                      })
                    }
                    className="accent-emerald-500"
                  />
                </label>
                <label className="flex items-center justify-between text-amber-200 cursor-pointer">
                  <span>Accept Minecraft EULA</span>
                  <input
                    type="checkbox"
                    checked={activeServer.config.eulaAccepted}
                    onChange={(e) =>
                      replaceServerInList({
                        ...activeServer,
                        config: {
                          ...activeServer.config,
                          eulaAccepted: e.target.checked,
                        },
                      })
                    }
                    className="accent-emerald-500"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void handleSaveServerPatch({ config: activeServer.config })
                  }
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Server Settings'}
                </button>
              </div>
            </div>
          )}

          {subTab === 'hosting' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {EXTERNAL_HOSTS.map((host) => (
                <div
                  key={host.name}
                  className="p-5 rounded-xl bg-[#0E1119] border border-white/8 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">
                        {host.name}
                      </h3>
                      <span className="text-[11px] font-mono text-cyan-400 shrink-0">
                        {host.tag}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {host.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/6">
                    <a
                      href={host.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/8 hover:bg-white/14 text-white"
                    >
                      Open Site
                      <ExternalLink className="w-3 h-3 text-cyan-400" />
                    </a>
                    {host.command && (
                      <button
                        type="button"
                        onClick={() => copyText(host.name, host.command!)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono bg-[#080A0F] hover:bg-[#141926] text-cyan-300 border border-white/10 cursor-pointer"
                      >
                        {copiedKey === host.name ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {host.command}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Create Persistent Server Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateServer}
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#0E1119] border border-white/12 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 bg-[#0B0E16]">
              <h2 className="text-base font-bold text-white">
                Create Persistent Server
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Server Name</label>
                  <input
                    type="text"
                    required
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Card Color</label>
                  <div className="grid grid-cols-4 gap-2">
                    {(['emerald', 'cyan', 'violet', 'amber'] as const).map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCreateIcon(c)}
                          className={`py-2 rounded-lg text-xs capitalize border cursor-pointer ${
                            createIcon === c
                              ? 'bg-white/12 border-white/35 text-white'
                              : 'bg-[#080A0F] border-white/8 text-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>

              {/* All 10 Server Softwares */}
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">
                  Server Software (All Major Engines)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {catalog.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => setCreateSoftware(sw.id)}
                      className={`px-2.5 py-2 rounded-lg text-xs font-medium border text-left transition-colors cursor-pointer ${
                        createSoftware === sw.id
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-white'
                          : 'bg-[#080A0F] border-white/8 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="font-semibold truncate">{sw.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 capitalize">
                        {sw.category}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">
                    Minecraft Version
                  </label>
                  <select
                    value={createMcVersion}
                    onChange={(e) => setCreateMcVersion(e.target.value)}
                    disabled={loadingCreateVersions}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    {(createVersionInfo?.mcVersions || ['1.21.4', '1.21.1', '1.20.4']).map(
                      (v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">
                    Software Build / Version
                  </label>
                  <select
                    value={createBuild}
                    onChange={(e) => setCreateBuild(e.target.value)}
                    disabled={loadingCreateVersions}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="latest">Latest Recommended</option>
                    {(createVersionInfo?.builds || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Port</label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={createPort}
                    onChange={(e) => setCreatePort(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">RAM (MB)</label>
                  <input
                    type="number"
                    min={1024}
                    max={32768}
                    step={512}
                    value={createRam}
                    onChange={(e) => setCreateRam(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">
                    Copy Mods From Modpack
                  </label>
                  <select
                    value={createImportProfileId}
                    onChange={(e) => setCreateImportProfileId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="">None (Blank Server)</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.mods.length} mods)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-amber-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={createEula}
                  onChange={(e) => setCreateEula(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>I accept the Minecraft EULA</span>
              </label>
            </div>

            <div className="px-6 py-4 border-t border-white/8 bg-[#0A0D14] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 border border-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-60"
              >
                {creating ? 'Creating...' : 'Create Server'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
