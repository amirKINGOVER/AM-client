export const APP_VERSION = '2.0.1';

export function parseSemver(tagOrVersion: string | null | undefined): [number, number, number] | null {
  if (!tagOrVersion) return null;
  const cleaned = tagOrVersion.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.');
  if (parts.length < 2) return null;
  const major = Number.parseInt(parts[0] || '0', 10);
  const minor = Number.parseInt(parts[1] || '0', 10);
  const patch = Number.parseInt(parts[2] || '0', 10);
  if (Number.isNaN(major) || Number.isNaN(minor) || Number.isNaN(patch)) {
    return null;
  }
  return [major, minor, patch];
}

export function isNewerVersion(
  candidateTag: string | null | undefined,
  currentVersion: string = APP_VERSION
): boolean {
  const candidate = parseSemver(candidateTag);
  const current = parseSemver(currentVersion);
  if (!candidate || !current) return false;
  for (let i = 0; i < 3; i++) {
    if (candidate[i] > current[i]) return true;
    if (candidate[i] < current[i]) return false;
  }
  return false;
}
