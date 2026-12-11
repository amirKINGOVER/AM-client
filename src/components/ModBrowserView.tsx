import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  Download,
  ExternalLink,
  Package,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import type {
  ClientProfile,
  ModCategory,
  ModrinthProjectDetail,
  ModrinthSearchHit,
  ModrinthVersion,
} from '../types/client.ts';

interface ModBrowserViewProps {
  profile: ClientProfile;
  onRefreshState: () => Promise<void>;
}

const CATEGORIES: Array<{ id: ModCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'optimization', label: 'Optimization' },
  { id: 'utility', label: 'Utility' },
  { id: 'worldgen', label: 'Worldgen' },
  { id: 'technology', label: 'Technology' },
  { id: 'magic', label: 'Magic' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'mobs', label: 'Mobs' },
  { id: 'decoration', label: 'Decoration' },
];

export const ModBrowserView: React.FC<ModBrowserViewProps> = ({
  profile,
  onRefreshState,
}) => {
  const [subTab, setSubTab] = useState<'discover' | 'modpacks' | 'installed'>('discover');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ModCategory>('all');
  const [mcFilter, setMcFilter] = useState<string>(profile.mcVersion);
  const [sortIndex, setSortIndex] = useState<'downloads' | 'relevance' | 'updated'>('downloads');
  const [hits, setHits] = useState<ModrinthSearchHit[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastPackProfileId, setLastPackProfileId] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  // Modpack install / upload target mode
  const [packCreateNewProfile, setPackCreateNewProfile] = useState(true);
  const [uploadingModpack, setUploadingModpack] = useState(false);
  const modpackUploadInputRef = useRef<HTMLInputElement | null>(null);

  // Project Detail Modal state
  const [selectedProject, setSelectedProject] =
    useState<ModrinthProjectDetail | null>(null);
  const [projectVersions, setProjectVersions] = useState<ModrinthVersion[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    setMcFilter(profile.mcVersion);
  }, [profile.mcVersion]);

  const runSearch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await clientApi.searchModrinth({
        query,
        category,
        mcVersion: subTab === 'modpacks' && mcFilter === profile.mcVersion ? 'all' : mcFilter,
        index: sortIndex,
        limit: 24,
        projectType: subTab === 'modpacks' ? 'modpack' : 'mod',
      });
      setHits(res.hits);
      setTotalHits(res.total_hits);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to query Modrinth API'
      );
    } finally {
      setLoading(false);
    }
  }, [query, category, mcFilter, sortIndex, subTab, profile.mcVersion]);

  useEffect(() => {
    if (subTab === 'discover' || subTab === 'modpacks') {
      const timer = setTimeout(() => {
        runSearch();
      }, 220);
      return () => clearTimeout(timer);
    }
  }, [subTab, runSearch]);

  const openProjectDetail = async (projectId: string) => {
    setLoadingDetail(true);
    setSelectedProject(null);
    setProjectVersions([]);
    try {
      const [detail, versions] = await Promise.all([
        clientApi.getModrinthProject(projectId),
        clientApi.getModrinthVersions(
          projectId,
          mcFilter === 'all' || subTab === 'modpacks' ? undefined : mcFilter
        ),
      ]);
      setSelectedProject(detail);
      setProjectVersions(versions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load mod details'
      );
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleInstall = async (projectId: string, versionId?: string) => {
    setInstallingId(projectId);
    setError(null);
    setNotice(null);
    setLastPackProfileId(null);
    try {
      const result = await clientApi.installMod(
        profile.id,
        projectId,
        versionId
      );
      await onRefreshState();
      if (result.installed.length > 0) {
        const names = result.installed.map((m) => m.title).join(', ');
        setNotice(
          `Installed ${names} into ${profile.name} (${profile.mcVersion} Fabric).`
        );
      } else if (result.skipped.length > 0) {
        setNotice(`${result.skipped.join(', ')} is already installed.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to install mod');
    } finally {
      setInstallingId(null);
    }
  };

  const handleInstallModpack = async (projectId: string, versionId?: string) => {
    setInstallingId(projectId);
    setError(null);
    setNotice(null);
    try {
      const result = await clientApi.installModpack({
        projectId,
        versionId,
        createNewProfile: packCreateNewProfile,
        targetProfileId: packCreateNewProfile ? undefined : profile.id,
      });
      await onRefreshState();
      setLastPackProfileId(result.profile.id);
      setNotice(
        `Modpack installed into "${result.profile.name}" (${result.installedCount} mods, ${result.overridesCount} override files). Ready for direct Play & Desktop Installer!`
      );
      if (result.errors.length > 0) {
        setError(result.errors.slice(0, 4).join(' · '));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to install modpack');
    } finally {
      setInstallingId(null);
    }
  };

  const handleModpackFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 40 * 1024 * 1024) {
      setError('Uploaded modpack archive must be smaller than 40 MB.');
      return;
    }

    setUploadingModpack(true);
    setError(null);
    setNotice(null);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Data = typeof reader.result === 'string' ? reader.result : '';
        const result = await clientApi.uploadModpack({
          fileName: file.name,
          base64Data,
          createNewProfile: packCreateNewProfile,
          targetProfileId: packCreateNewProfile ? undefined : profile.id,
        });
        await onRefreshState();
        setLastPackProfileId(result.profile.id);
        setNotice(
          `Uploaded "${file.name}" into "${result.profile.name}" (${result.installedCount} mods, ${result.overridesCount} config/resource files). Included in Desktop Installer!`
        );
        if (result.errors.length > 0) {
          setError(result.errors.slice(0, 4).join(' · '));
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to import uploaded modpack'
        );
      } finally {
        setUploadingModpack(false);
      }
    };
    reader.onerror = () => {
      setUploadingModpack(false);
      setError('Unable to read the selected modpack file.');
    };
    reader.readAsDataURL(file);
  };

  const handleToggle = async (modId: string) => {
    try {
      await clientApi.toggleMod(profile.id, modId);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle mod');
    }
  };

  const handleUninstall = async (modId: string) => {
    try {
      await clientApi.uninstallMod(profile.id, modId);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove mod');
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setError(null);
    try {
      await clientApi.checkModUpdates(profile.id);
      await onRefreshState();
      setNotice('Checked Modrinth for compatible updates.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update check failed');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const installedIds = new Set(profile.mods.map((m) => m.projectId));

  return (
    <div className="space-y-6">
      <input
        ref={modpackUploadInputRef}
        type="file"
        accept=".mrpack,.zip"
        className="hidden"
        onChange={handleModpackFileUpload}
      />

      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Modrinth Mods & Modpacks Manager
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Browse Fabric mods & Modrinth modpacks, or upload local{' '}
            <code className="text-cyan-300">.mrpack</code> /{' '}
            <code className="text-cyan-300">.zip</code> packs directly into{' '}
            <span className="text-slate-200 font-medium">{profile.name}</span>{' '}
            and its Desktop Installer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start">
          <button
            onClick={() => modpackUploadInputRef.current?.click()}
            disabled={uploadingModpack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploadingModpack ? 'Importing Modpack...' : 'Upload Modpack (.mrpack / .zip)'}
          </button>

          {/* Segmented Control */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0E1119] border border-white/10">
            <button
              onClick={() => setSubTab('discover')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'discover'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Discover Mods
            </button>
            <button
              onClick={() => setSubTab('modpacks')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'modpacks'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Discover Modpacks
            </button>
            <button
              onClick={() => setSubTab('installed')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'installed'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Installed ({profile.mods.length})
            </button>
          </div>
        </div>
      </div>

      {/* Modpack Target Toggle */}
      {(subTab === 'modpacks' || uploadingModpack) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-[#0E1119] border border-cyan-500/20 text-xs">
          <div className="text-slate-300">
            Modpack destination for downloads & file uploads:
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setPackCreateNewProfile(true)}
              className={`px-3 py-1.5 rounded-md font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                packCreateNewProfile
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                  : 'bg-[#080A0F] text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              Create New Profile + Installer
            </button>
            <button
              onClick={() => setPackCreateNewProfile(false)}
              className={`px-3 py-1.5 rounded-md font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                !packCreateNewProfile
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                  : 'bg-[#080A0F] text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              Add to Current ({profile.name})
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-xs text-cyan-200">
          <span>{notice}</span>
          <div className="flex items-center gap-2 shrink-0">
            {lastPackProfileId && (
              <a
                href={clientApi.getDesktopBundleUrl(lastPackProfileId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Installer (.zip)
              </a>
            )}
            <button
              onClick={() => setNotice(null)}
              className="text-cyan-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
          {error}
        </div>
      )}

      {subTab === 'discover' || subTab === 'modpacks' ? (
        <div className="space-y-5">
          {/* Search & Filters */}
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  subTab === 'modpacks'
                    ? 'Search Fabric modpacks on Modrinth (e.g. Fabulously Optimized, Simply Optimized)...'
                    : 'Search Fabric mods on Modrinth (e.g. Sodium, Iris, Lithium, Mod Menu)...'
                }
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg bg-[#0E1119] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <select
              value={mcFilter}
              onChange={(e) => setMcFilter(e.target.value)}
              aria-label="Filter by Minecraft version"
              className="px-3.5 py-2.5 text-xs font-mono rounded-lg bg-[#0E1119] border border-white/10 text-slate-200 focus:outline-none focus:border-cyan-500"
            >
              <option value={profile.mcVersion}>
                MC {profile.mcVersion} (Profile)
              </option>
              {profile.mcVersion !== '26.4' && <option value="26.4">MC 26.4</option>}
              {profile.mcVersion !== '1.21.4' && <option value="1.21.4">MC 1.21.4</option>}
              {profile.mcVersion !== '1.21.1' && <option value="1.21.1">MC 1.21.1</option>}
              {profile.mcVersion !== '1.20.4' && <option value="1.20.4">MC 1.20.4</option>}
              {profile.mcVersion !== '1.20.1' && <option value="1.20.1">MC 1.20.1</option>}
              <option value="all">All Versions</option>
            </select>

            <select
              value={sortIndex}
              onChange={(e) =>
                setSortIndex(e.target.value as 'downloads' | 'relevance' | 'updated')
              }
              aria-label="Sort results"
              className="px-3.5 py-2.5 text-xs rounded-lg bg-[#0E1119] border border-white/10 text-slate-200 focus:outline-none focus:border-cyan-500"
            >
              <option value="downloads">Most Downloaded</option>
              <option value="relevance">Relevance</option>
              <option value="updated">Recently Updated</option>
            </select>
          </div>

          {/* Category Filter Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat.id
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'bg-[#0E1119] text-slate-400 hover:text-white border border-white/8'
                }`}
              >
                {cat.label}
              </button>
            ))}
            <span className="ml-auto text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap pl-3">
              {totalHits.toLocaleString()} results
            </span>
          </div>

          {/* Results Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-32 rounded-xl bg-[#0E1119] border border-white/8 animate-pulse"
                />
              ))}
            </div>
          ) : hits.length === 0 ? (
            <div className="p-10 rounded-xl bg-[#0E1119] border border-white/8 text-center space-y-2">
              <Package className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-white">
                No matching Fabric {subTab === 'modpacks' ? 'modpacks' : 'mods'} found
              </div>
              <p className="text-xs text-slate-400">
                Try switching the Minecraft version filter to "All Versions" or
                adjusting your search query.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {hits.map((item) => {
                const isInstalled = subTab === 'discover' && installedIds.has(item.project_id);
                const isInstalling = installingId === item.project_id;
                return (
                  <div
                    key={item.project_id}
                    className="p-4 rounded-xl bg-[#0E1119] border border-white/8 hover:border-white/15 transition-colors flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      {item.icon_url ? (
                        <img
                          src={item.icon_url}
                          alt={`${item.title} icon`}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg bg-[#161B28] object-cover shrink-0 border border-white/10"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-[#161B28] border border-white/10 flex items-center justify-center shrink-0">
                          <Package className="w-5 h-5 text-slate-500" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <button
                            onClick={() => openProjectDetail(item.project_id)}
                            className="text-base font-semibold text-white hover:text-cyan-300 transition-colors truncate text-left cursor-pointer"
                          >
                            {item.title}
                          </button>
                          <span className="text-xs text-slate-400 font-mono tabular-nums shrink-0">
                            {formatCompactNumber(item.downloads)} dl
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                          <span>by {item.author}</span>
                          <span aria-hidden="true">·</span>
                          <span>{subTab === 'modpacks' ? 'Fabric Modpack' : 'Fabric'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">
                            {item.display_categories.slice(0, 2).join(', ') || 'Mod'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 line-clamp-2 mt-2 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/6">
                      <span className="text-xs text-slate-400">
                        Client: {item.client_side} · Server: {item.server_side}
                      </span>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => openProjectDetail(item.project_id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Versions
                        </button>

                        {subTab === 'modpacks' ? (
                          <button
                            onClick={() => handleInstallModpack(item.project_id)}
                            disabled={isInstalling}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {isInstalling ? 'Downloading Pack...' : 'Install Modpack'}
                          </button>
                        ) : isInstalled ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 whitespace-nowrap shrink-0">
                            <Check className="w-3.5 h-3.5" />
                            Installed
                          </span>
                        ) : (
                          <button
                            onClick={() => handleInstall(item.project_id)}
                            disabled={isInstalling}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {isInstalling ? 'Installing...' : 'Install'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Installed Mods Tab */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-400 font-mono">
              Directory: {profile.gameDir}/mods
            </span>
            <div className="flex items-center gap-2.5">
              <a
                href={clientApi.getDesktopBundleUrl(profile.id)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Installer (.zip)
              </a>
              <button
                onClick={handleCheckUpdates}
                disabled={checkingUpdates || profile.mods.length === 0}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#0E1119] hover:bg-[#161B28] text-slate-200 border border-white/10 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin' : ''}`}
                />
                Check Modrinth Updates
              </button>
            </div>
          </div>

          {profile.mods.length === 0 ? (
            <div className="p-12 rounded-xl bg-[#0E1119] border border-white/8 text-center space-y-3">
              <Package className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-base font-medium text-white">
                No Fabric mods installed in {profile.name}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Install individual mods, download a Fabric Modpack, or upload a
                local .mrpack / .zip modpack archive to populate this profile and
                Desktop Installer.
              </p>
              <button
                onClick={() => setSubTab('discover')}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors cursor-pointer"
              >
                Browse Modrinth Mods
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-[#0E1119] border border-white/8 divide-y divide-white/6">
              {profile.mods.map((mod) => (
                <div
                  key={mod.projectId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {mod.iconUrl ? (
                      <img
                        src={mod.iconUrl}
                        alt={mod.title}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-lg bg-[#161B28] object-cover shrink-0 border border-white/10"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[#161B28] border border-white/10 flex items-center justify-center shrink-0">
                        <Package className="w-4 h-4 text-slate-500" />
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm font-semibold truncate ${
                            mod.enabled ? 'text-white' : 'text-slate-500 line-through'
                          }`}
                        >
                          {mod.title}
                        </span>
                        {mod.isAutoDependency && (
                          <span className="text-xs text-cyan-400">
                            Dependency
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                        <span>{mod.versionNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mod.fileName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{(mod.fileSize / 1024).toFixed(0)} KB</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {mod.updateAvailable && (
                      <button
                        onClick={() =>
                          handleInstall(
                            mod.projectId,
                            mod.updateAvailable!.versionId
                          )
                        }
                        disabled={installingId === mod.projectId}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/30 transition-colors cursor-pointer"
                      >
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        Update to {mod.updateAvailable.versionNumber}
                      </button>
                    )}

                    <button
                      onClick={() => handleToggle(mod.projectId)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        mod.enabled
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25 hover:bg-emerald-500/20'
                          : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                      }`}
                    >
                      {mod.enabled ? 'Enabled' : 'Disabled'}
                    </button>

                    <button
                      onClick={() => handleUninstall(mod.projectId)}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="Uninstall mod"
                      aria-label={`Uninstall ${mod.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Project Detail & Version Picker Modal */}
      {(selectedProject || loadingDetail) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl bg-[#10131C] border border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
              <h2 className="text-base font-semibold text-white truncate">
                {selectedProject ? selectedProject.title : 'Loading Mod Details...'}
              </h2>
              <button
                onClick={() => {
                  setSelectedProject(null);
                  setLoadingDetail(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {loadingDetail && !selectedProject ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  Fetching Modrinth project metadata and Fabric releases...
                </div>
              ) : (
                selectedProject && (
                  <>
                    <div className="flex items-start gap-4">
                      {selectedProject.icon_url && (
                        <img
                          src={selectedProject.icon_url}
                          alt={selectedProject.title}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-xl bg-[#161B28] object-cover border border-white/10 shrink-0"
                        />
                      )}
                      <div className="space-y-1.5">
                        <p className="text-sm text-slate-200 leading-relaxed">
                          {selectedProject.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 font-mono">
                          <span>
                            {selectedProject.downloads.toLocaleString()} downloads
                          </span>
                          <span>·</span>
                          <span>License: {selectedProject.license?.id || 'MIT'}</span>
                          <span>·</span>
                          <a
                            href={`https://modrinth.com/${subTab === 'modpacks' ? 'modpack' : 'mod'}/${selectedProject.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                          >
                            Modrinth Page
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                        Compatible Fabric Releases ({mcFilter === 'all' || subTab === 'modpacks' ? 'All' : mcFilter})
                      </h3>
                      {projectVersions.length === 0 ? (
                        <div className="p-4 rounded-lg bg-[#161B28] text-xs text-slate-400">
                          No Fabric versions explicitly tagged for MC {mcFilter}.
                          Switch the MC filter to "All Versions" to view older
                          releases.
                        </div>
                      ) : (
                        <div className="rounded-lg border border-white/8 divide-y divide-white/6 max-h-64 overflow-y-auto">
                          {projectVersions.slice(0, 12).map((ver) => (
                            <div
                              key={ver.id}
                              className="p-3 flex items-center justify-between gap-3 bg-[#0C0F17]"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white truncate">
                                  {ver.name} ({ver.version_number})
                                </div>
                                <div className="text-xs text-slate-400 font-mono mt-0.5">
                                  {ver.game_versions.slice(0, 4).join(', ')} ·{' '}
                                  {ver.version_type} ·{' '}
                                  {ver.dependencies.filter(
                                    (d) => d.dependency_type === 'required'
                                  ).length}{' '}
                                  required deps
                                </div>
                              </div>
                              <button
                                onClick={() =>
                                  subTab === 'modpacks'
                                    ? handleInstallModpack(selectedProject.id, ver.id)
                                    : handleInstall(selectedProject.id, ver.id)
                                }
                                disabled={installingId === selectedProject.id}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors shrink-0 cursor-pointer"
                              >
                                {installingId === selectedProject.id
                                  ? 'Installing...'
                                  : subTab === 'modpacks'
                                    ? 'Install Pack'
                                    : 'Install Version'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}
