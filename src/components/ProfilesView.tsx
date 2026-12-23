import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  Folder,
  Package,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import type {
  ClientProfile,
  FabricLoaderVersion,
  MinecraftVersion,
} from '../types/client.ts';

interface ProfilesViewProps {
  profiles: ClientProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onOpenModsTab?: (profileId: string) => void;
  onOpenModpackSettings?: (profile: ClientProfile) => void;
  onProfilesUpdated: (profiles: ClientProfile[], activeId?: string) => void;
  onRefreshState: () => Promise<void>;
}

export const ProfilesView: React.FC<ProfilesViewProps> = ({
  profiles,
  activeProfileId,
  onSelectProfile,
  onOpenModsTab,
  onOpenModpackSettings,
  onRefreshState,
}) => {
  const [mcVersions, setMcVersions] = useState<MinecraftVersion[]>([]);
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [fabricLoaders, setFabricLoaders] = useState<FabricLoaderVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMcVersion, setNewMcVersion] = useState('1.21.4');
  const [newFabricVersion, setNewFabricVersion] = useState('0.16.10');
  const [newRamMb, setNewRamMb] = useState(4096);
  const [newIcon, setNewIcon] = useState<ClientProfile['iconVariant']>('violet');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [avatarTargetId, setAvatarTargetId] = useState<string | null>(null);
  const [modUploadTargetId, setModUploadTargetId] = useState<string | null>(null);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);
  const modJarFileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingVersions(true);
    clientApi
      .getMinecraftVersions(includeSnapshots)
      .then((list) => {
        if (!active) return;
        setMcVersions(list);
        if (list.length > 0 && !list.some((v) => v.id === newMcVersion)) {
          setNewMcVersion(list[0].id);
        }
      })
      .catch(() => {
        // Fallback handled silently if offline
      })
      .finally(() => {
        if (active) setLoadingVersions(false);
      });
    return () => {
      active = false;
    };
  }, [includeSnapshots]);

  useEffect(() => {
    let active = true;
    if (!newMcVersion) return;
    clientApi
      .getFabricLoaders(newMcVersion)
      .then((loaders) => {
        if (!active) return;
        setFabricLoaders(loaders);
        const stable = loaders.find((l) => l.stable) || loaders[0];
        if (stable) setNewFabricVersion(stable.version);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [newMcVersion]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusyId('create');
    setError(null);
    try {
      await clientApi.createProfile({
        name: newName.trim(),
        mcVersion: newMcVersion,
        fabricVersion: newFabricVersion,
        iconVariant: newIcon,
        ramMb: newRamMb,
      });
      await onRefreshState();
      setNewName('');
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create profile');
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSubmit = async (id: string) => {
    if (!renameValue.trim()) {
      setRenamingId(null);
      return;
    }
    setBusyId(id);
    try {
      await clientApi.updateProfile(id, { name: renameValue.trim() });
      await onRefreshState();
      setRenamingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await clientApi.duplicateProfile(id);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await clientApi.deleteProfile(id);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleVersionChange = async (
    profile: ClientProfile,
    mcVersion: string
  ) => {
    setBusyId(profile.id);
    setError(null);
    try {
      const report = await clientApi.switchProfileVersion(profile.id, mcVersion);
      await onRefreshState();
      if (report.incompatibleMods.length > 0) {
        setError(
          `Updated ${profile.name} to Minecraft ${mcVersion}, but ${report.incompatibleMods.length} installed mod(s) do not support ${mcVersion} yet: ${report.incompatibleMods.map((m) => m.title).join(', ')}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update version');
    } finally {
      setBusyId(null);
    }
  };

  const handlePickProfilePhoto = (id: string) => {
    setAvatarTargetId(id);
    iconFileInputRef.current?.click();
  };

  const handleProfilePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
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
      setBusyId(targetId);
      setError(null);
      try {
        await clientApi.updateProfileAvatar(targetId, dataUrl);
        await onRefreshState();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update photo');
      } finally {
        setBusyId(null);
        setAvatarTargetId(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetProfilePhoto = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await clientApi.updateProfileAvatar(id, null);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset photo');
    } finally {
      setBusyId(null);
    }
  };

  const handlePickModsForProfile = (id: string) => {
    setModUploadTargetId(id);
    modJarFileInputRef.current?.click();
  };

  const handleProfileModsSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const selectedFiles = Array.from(e.target.files || []);
    const targetId = modUploadTargetId;
    e.target.value = '';
    if (selectedFiles.length === 0 || !targetId) return;

    const jarFiles = selectedFiles.filter((f) =>
      f.name.toLowerCase().endsWith('.jar')
    );
    if (jarFiles.length === 0) {
      setError('Please select .jar mod files only.');
      return;
    }
    const totalBytes = jarFiles.reduce((acc, f) => acc + f.size, 0);
    if (totalBytes > 30 * 1024 * 1024) {
      setError('Selected .jar mods exceed 30 MB per upload batch.');
      return;
    }

    setBusyId(targetId);
    setError(null);
    setNotice(null);
    try {
      const payload = await Promise.all(
        jarFiles.map(
          (file) =>
            new Promise<{ fileName: string; base64Data: string }>(
              (resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    resolve({ fileName: file.name, base64Data: reader.result });
                  } else {
                    reject(new Error(`Unable to read ${file.name}`));
                  }
                };
                reader.onerror = () =>
                  reject(new Error(`Unable to read ${file.name}`));
                reader.readAsDataURL(file);
              }
            )
        )
      );
      const res = await clientApi.uploadMods(targetId, payload);
      await onRefreshState();
      if (res.installed.length > 0) {
        setNotice(
          `Uploaded ${res.installed.length} mod(s) into "${res.profile.name}": ${res.installed
            .map((m) => m.title)
            .join(', ')}`
        );
      }
      if (res.errors.length > 0) {
        setError(res.errors.join(' · '));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to upload .jar mods'
      );
    } finally {
      setBusyId(null);
      setModUploadTargetId(null);
    }
  };

  const accentSwatch: Record<ClientProfile['iconVariant'], string> = {
    violet: 'from-violet-600/30 to-violet-900/20 text-violet-300 border-violet-500/30',
    cyan: 'from-cyan-600/30 to-cyan-900/20 text-cyan-300 border-cyan-500/30',
    cobalt: 'from-blue-600/30 to-blue-900/20 text-blue-300 border-blue-500/30',
    emerald: 'from-emerald-600/30 to-emerald-900/20 text-emerald-300 border-emerald-500/30',
  };

  return (
    <div className="space-y-6">
      <input
        ref={iconFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleProfilePhotoSelected}
      />
      <input
        ref={modJarFileInputRef}
        type="file"
        accept=".jar"
        multiple
        className="hidden"
        onChange={handleProfileModsSelected}
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Profiles & Version Instances
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Each profile keeps an isolated mod folder, Fabric loader version,
            options.txt, and keybind layout.
          </p>
        </div>

        <button
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-violet-600 hover:bg-violet-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Profile
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="p-6 rounded-xl bg-[#0E1119] border border-white/10 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <h2 className="text-base font-semibold text-white">
              Create Fabric Profile
            </h2>
            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSnapshots}
                onChange={(e) => setIncludeSnapshots(e.target.checked)}
                className="accent-cyan-500"
              />
              Include Minecraft Snapshots
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                Profile Name
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Skyblock 1.21.4"
                className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                Minecraft Version {loadingVersions ? '(Syncing...)' : ''}
              </label>
              <select
                value={newMcVersion}
                onChange={(e) => setNewMcVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-500"
              >
                {mcVersions.length > 0 ? (
                  mcVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} ({v.type})
                    </option>
                  ))
                ) : (
                  <>
                    <option value="26.4">26.4 (release)</option>
                    <option value="1.21.4">1.21.4 (release)</option>
                    <option value="1.21.1">1.21.1 (release)</option>
                    <option value="1.20.4">1.20.4 (release)</option>
                    <option value="1.20.1">1.20.1 (release)</option>
                  </>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                Fabric Loader Version
              </label>
              <select
                value={newFabricVersion}
                onChange={(e) => setNewFabricVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white font-mono focus:outline-none focus:border-cyan-500"
              >
                {fabricLoaders.length > 0 ? (
                  fabricLoaders.map((l) => (
                    <option key={l.version} value={l.version}>
                      {l.version} {l.stable ? '(Stable)' : '(Beta)'}
                    </option>
                  ))
                ) : (
                  <option value="0.16.10">0.16.10</option>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                RAM Allocation ({newRamMb} MB)
              </label>
              <input
                type="range"
                min={2048}
                max={16384}
                step={512}
                value={newRamMb}
                onChange={(e) => setNewRamMb(Number(e.target.value))}
                className="w-full accent-violet-500 mt-2"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Profile Accent:</span>
              {(['violet', 'cyan', 'cobalt', 'emerald'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setNewIcon(v)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize border transition-colors cursor-pointer ${
                    newIcon === v
                      ? 'bg-white/10 border-white/30 text-white'
                      : 'border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-lg border border-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'create'}
                className="px-4 py-2 text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 rounded-lg transition-colors cursor-pointer"
              >
                {busyId === 'create' ? 'Creating...' : 'Create Instance'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Profile List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {profiles.map((profile) => {
          const isActive = profile.id === activeProfileId;
          const totalSizeMb = (
            profile.mods.reduce((acc, m) => acc + (m.fileSize || 0), 0) /
            (1024 * 1024)
          ).toFixed(2);

          return (
            <div
              key={profile.id}
              className={`rounded-xl p-5 border transition-colors ${
                isActive
                  ? 'bg-[#121724] border-cyan-500/40'
                  : 'bg-[#0E1119] border-white/8 hover:border-white/15'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  {profile.customIconUrl ? (
                    <img
                      src={profile.customIconUrl}
                      alt={`${profile.name} icon`}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border border-white/15 shrink-0 bg-slate-900"
                    />
                  ) : (
                    <div
                      className={`w-11 h-11 rounded-lg bg-gradient-to-br border flex items-center justify-center font-display font-bold text-base shrink-0 ${accentSwatch[profile.iconVariant]}`}
                    >
                      {profile.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0">
                    {renamingId === profile.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameSubmit(profile.id);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          autoFocus
                          className="px-2.5 py-1 text-sm rounded bg-[#080A0F] border border-cyan-500 text-white focus:outline-none"
                        />
                        <button
                          onClick={() => handleRenameSubmit(profile.id)}
                          className="p-1.5 rounded bg-cyan-600 text-white cursor-pointer"
                          aria-label="Save profile name"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-white truncate">
                          {profile.name}
                        </h3>
                        {isActive && (
                          <span className="text-xs font-medium text-cyan-400">
                            Active
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums mt-1">
                      <span>MC {profile.mcVersion}</span>
                      <span aria-hidden="true">·</span>
                      <span>Fabric {profile.fabricVersion}</span>
                      <span aria-hidden="true">·</span>
                      <span>{profile.ramMb} MB RAM</span>
                    </div>
                  </div>
                </div>

                {!isActive && (
                  <button
                    onClick={() => onSelectProfile(profile.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/14 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Switch To
                  </button>
                )}
              </div>

              <div className="mt-4 pt-4 border-t border-white/6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-slate-400 font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <Folder className="w-3.5 h-3.5 text-slate-500" />
                    {profile.mods.length} mods ({totalSizeMb} MB)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {mcVersions.length > 0 && (
                    <select
                      value={profile.mcVersion}
                      disabled={busyId === profile.id}
                      onChange={(e) =>
                        handleVersionChange(profile, e.target.value)
                      }
                      aria-label={`Change Minecraft version for ${profile.name}`}
                      className="px-2.5 py-1.5 rounded-lg bg-[#080A0F] border border-white/10 text-xs text-slate-300 font-mono focus:outline-none focus:border-cyan-500"
                    >
                      {mcVersions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.id}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    onClick={() => handlePickModsForProfile(profile.id)}
                    disabled={busyId === profile.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 border border-emerald-500/25 transition-colors cursor-pointer"
                    title="Upload .jar mod(s) to this profile / modpack"
                    aria-label={`Upload .jar mod to ${profile.name}`}
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    Upload Mod
                  </button>

                  {onOpenModpackSettings && (
                    <button
                      onClick={() => onOpenModpackSettings(profile)}
                      className="p-2 rounded-lg text-slate-300 hover:text-cyan-300 bg-white/[0.04] hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
                      title="Modpack / Profile Settings"
                      aria-label={`Open settings for ${profile.name}`}
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {onOpenModsTab && (
                    <button
                      onClick={() => onOpenModsTab(profile.id)}
                      className="p-2 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/6 transition-colors cursor-pointer"
                      title="Open Mods & Modpacks Hub for this profile"
                      aria-label={`Manage mods for ${profile.name}`}
                    >
                      <Package className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    onClick={() => handlePickProfilePhoto(profile.id)}
                    disabled={busyId === profile.id}
                    className="p-2 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/6 transition-colors cursor-pointer"
                    title="Change profile photo"
                    aria-label="Change profile photo"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>

                  {profile.customIconUrl && (
                    <button
                      onClick={() => handleResetProfilePhoto(profile.id)}
                      disabled={busyId === profile.id}
                      className="p-2 rounded-lg text-slate-400 hover:text-amber-300 hover:bg-amber-500/10 transition-colors cursor-pointer"
                      title="Reset profile photo to default"
                      aria-label="Reset profile photo"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setRenamingId(profile.id);
                      setRenameValue(profile.name);
                    }}
                    className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/6 transition-colors cursor-pointer"
                    title="Rename profile"
                    aria-label="Rename profile"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    onClick={() => handleDuplicate(profile.id)}
                    disabled={busyId === profile.id}
                    className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/6 transition-colors cursor-pointer"
                    title="Duplicate profile and mods"
                    aria-label="Duplicate profile"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>

                  <a
                    href={clientApi.getExportUrl(profile.id)}
                    className="p-2 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/6 transition-colors"
                    title="Export .mrpack"
                    aria-label="Export .mrpack"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>

                  {profiles.length > 1 && (
                    <button
                      onClick={() => handleDelete(profile.id)}
                      disabled={busyId === profile.id}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="Delete profile"
                      aria-label="Delete profile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
