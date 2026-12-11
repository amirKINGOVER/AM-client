import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AccountSession, ClientAppState } from '../src/types/client.ts';
import { APP_VERSION } from '../src/utils/version.ts';
import {
  DATA_ROOT,
  deleteAccountInState,
  loadState,
  setAccountInState,
  switchActiveAccountInState,
  updateAccountAvatarInState,
  upsertAccountInState,
  validateImageDataUrl,
} from './store.ts';

const TOKEN_FILE = path.join(DATA_ROOT, 'auth_tokens.json');
const USER_AGENT = `AM-CLIENT/${APP_VERSION} (amclient.dev)`;

// Official public Minecraft Launcher native OAuth client ID (no client secret required)
const OFFICIAL_LIVE_CLIENT_ID = '00000000402b5328';
const OFFICIAL_LIVE_REDIRECT_URI = 'https://login.live.com/oauth20_desktop.srf';
const OFFICIAL_LIVE_SCOPE = 'service::user.auth.xboxlive.com::MBI_SSL';

interface StoredTokenEntry {
  mcAccessToken?: string;
  msRefreshToken?: string;
  oauthFlow?: 'live' | 'device';
  xuid?: string;
  modrinthToken?: string;
  expiresAt?: string;
}

type TokenStore = Record<string, StoredTokenEntry>;

let lastMicrosoftAuthEvent: {
  at: number;
  ok: boolean;
  error?: string;
  username?: string;
} | null = null;

export function recordMicrosoftAuthEvent(event: {
  ok: boolean;
  error?: string;
  username?: string;
}): void {
  lastMicrosoftAuthEvent = {
    at: Date.now(),
    ...event,
  };
}

function readTokenStore(): TokenStore {
  try {
    if (!fs.existsSync(TOKEN_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf-8')) as Record<string, unknown>;
    if (typeof parsed.accessToken === 'string') {
      return {
        legacy: {
          mcAccessToken: parsed.accessToken,
          expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : undefined,
        },
      };
    }
    return parsed as TokenStore;
  } catch {
    return {};
  }
}

function writeTokenStore(store: TokenStore): void {
  if (!fs.existsSync(DATA_ROOT)) {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
  }
  const tmpPath = `${TOKEN_FILE}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, TOKEN_FILE);
}

function saveAccountToken(accountId: string, entry: StoredTokenEntry): void {
  const store = readTokenStore();
  store[accountId] = { ...(store[accountId] || {}), ...entry };
  writeTokenStore(store);
}

function removeAccountToken(accountId: string): void {
  const store = readTokenStore();
  if (store[accountId]) {
    delete store[accountId];
    writeTokenStore(store);
  }
}

interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

const MS_CLIENT_ID = process.env.MS_CLIENT_ID || '';

export function getAuthConfiguration() {
  const state = loadState();
  return {
    account: state.account,
    accounts: state.accounts,
    activeAccountId: state.activeAccountId,
    microsoftOAuthConfigured: Boolean(MS_CLIENT_ID),
    microsoftBrowserAuthSupported: true,
    lastMicrosoftAuth: lastMicrosoftAuthEvent,
  };
}

export function getMicrosoftBrowserAuthUrl(): string {
  const params = new URLSearchParams({
    client_id: OFFICIAL_LIVE_CLIENT_ID,
    response_type: 'code',
    redirect_uri: OFFICIAL_LIVE_REDIRECT_URI,
    scope: OFFICIAL_LIVE_SCOPE,
    prompt: 'select_account',
  });
  return `https://login.live.com/oauth20_authorize.srf?${params.toString()}`;
}

function extractAuthCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste the Microsoft redirect URL or authorization code.');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error('Invalid Microsoft redirect URL.');
    }
    const errDesc =
      parsed.searchParams.get('error_description') ||
      parsed.searchParams.get('error');
    if (errDesc) {
      throw new Error(`Microsoft sign-in cancelled: ${errDesc}`);
    }
    const code = parsed.searchParams.get('code');
    if (!code) {
      throw new Error('No authorization code found in that redirect URL.');
    }
    return code;
  }
  if (trimmed.includes('code=')) {
    const match = trimmed.match(/[?&]?code=([^&\s]+)/);
    if (match?.[1]) {
      return decodeURIComponent(match[1]);
    }
  }
  return trimmed;
}

async function authenticateXboxAndMinecraft(
  msAccessToken: string,
  oauthFlow: 'live' | 'device'
): Promise<{
  mcAccessToken: string;
  expiresAt: string;
  xuid: string;
  mcProfile: { id: string; name: string };
}> {
  const ticketCandidates =
    oauthFlow === 'live'
      ? [`t=${msAccessToken}`, `d=${msAccessToken}`, msAccessToken]
      : [`d=${msAccessToken}`, msAccessToken];

  interface XblAuthResponse {
    Token: string;
    DisplayClaims: { xui: Array<{ uhs: string; xid?: string }> };
  }

  let xblJson: XblAuthResponse | null = null;

  let lastXblStatus = 0;
  for (const ticket of ticketCandidates) {
    const xblRes = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify({
        Properties: {
          AuthMethod: 'RPS',
          SiteName: 'user.auth.xboxlive.com',
          RpsTicket: ticket,
        },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT',
      }),
    });
    if (xblRes.ok) {
      xblJson = (await xblRes.json()) as XblAuthResponse;
      break;
    }
    lastXblStatus = xblRes.status;
  }

  if (!xblJson) {
    throw new Error(`Xbox Live authentication failed (${lastXblStatus || 'network'}).`);
  }

  const uhs = xblJson.DisplayClaims?.xui?.[0]?.uhs;
  if (!uhs) {
    throw new Error('Xbox Live response missing user hash.');
  }

  // Step 2: Obtain XSTS token
  const xstsRes = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblJson.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
  });

  if (!xstsRes.ok) {
    let xErrCode = 0;
    try {
      const errBody = (await xstsRes.json()) as { XErr?: number };
      xErrCode = errBody.XErr || 0;
    } catch {
      // ignore parse failure
    }
    if (xErrCode === 2148916233) {
      throw new Error(
        'This Microsoft account does not have an Xbox Live profile. Sign in at xbox.com once to create one.'
      );
    }
    if (xErrCode === 2148916235) {
      throw new Error('Xbox Live is unavailable in this account region.');
    }
    if (xErrCode === 2148916238) {
      throw new Error(
        'This account is a child account and must be added to a Microsoft Family by an adult.'
      );
    }
    throw new Error(`XSTS authorization failed (${xstsRes.status}).`);
  }

  const xstsJson = (await xstsRes.json()) as {
    Token: string;
    DisplayClaims?: { xui?: Array<{ uhs?: string; xid?: string }> };
  };
  const xuid =
    xstsJson.DisplayClaims?.xui?.[0]?.xid ||
    xblJson.DisplayClaims?.xui?.[0]?.xid ||
    '0';

  // Step 3: Login to Minecraft Services
  const mcAuthRes = await fetch(
    'https://api.minecraftservices.com/authentication/login_with_xbox',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify({
        identityToken: `XBL3.0 x=${uhs};${xstsJson.Token}`,
      }),
    }
  );
  if (!mcAuthRes.ok) {
    throw new Error(`Minecraft Services login failed (${mcAuthRes.status}).`);
  }
  const mcAuthJson = (await mcAuthRes.json()) as {
    access_token: string;
    expires_in: number;
  };

  // Step 4: Fetch Official Minecraft Profile & Verify Game Ownership
  const profileRes = await fetch(
    'https://api.minecraftservices.com/minecraft/profile',
    {
      headers: {
        Authorization: `Bearer ${mcAuthJson.access_token}`,
        'User-Agent': USER_AGENT,
      },
    }
  );
  if (!profileRes.ok) {
    throw new Error(
      'This Microsoft account does not own Minecraft Java Edition (or has not set up an in-game profile).'
    );
  }
  const mcProfile = (await profileRes.json()) as { id: string; name: string };
  const expiresAt = new Date(
    Date.now() + (mcAuthJson.expires_in || 86400) * 1000
  ).toISOString();

  return {
    mcAccessToken: mcAuthJson.access_token,
    expiresAt,
    xuid,
    mcProfile,
  };
}

function finalizeMicrosoftAccountSession(params: {
  mcAccessToken: string;
  msRefreshToken?: string;
  oauthFlow: 'live' | 'device';
  xuid: string;
  expiresAt: string;
  mcProfile: { id: string; name: string };
}): ClientAppState {
  const formattedUuid = formatUuid(params.mcProfile.id);
  const accountId = `ms-${formattedUuid}`;
  const session: AccountSession = {
    id: accountId,
    type: 'microsoft',
    username: params.mcProfile.name,
    uuid: formattedUuid,
    skinUrl: `https://mc-heads.net/avatar/${params.mcProfile.id}/64`,
    authenticatedAt: new Date().toISOString(),
    expiresAt: params.expiresAt,
  };

  saveAccountToken(accountId, {
    mcAccessToken: params.mcAccessToken,
    msRefreshToken: params.msRefreshToken,
    oauthFlow: params.oauthFlow,
    xuid: params.xuid,
    expiresAt: params.expiresAt,
  });

  const nextState = upsertAccountInState(session);
  recordMicrosoftAuthEvent({ ok: true, username: session.username });
  return nextState;
}

/**
 * Completes official Microsoft sign-in using an authorization code or desktop redirect URL
 * obtained via login.live.com/oauth20_authorize.srf (client ID 00000000402b5328).
 */
export async function exchangeMicrosoftAuthCode(
  codeOrUrl: string
): Promise<ClientAppState> {
  try {
    const code = extractAuthCode(codeOrUrl);
    const body = new URLSearchParams({
      client_id: OFFICIAL_LIVE_CLIENT_ID,
      code,
      grant_type: 'authorization_code',
      redirect_uri: OFFICIAL_LIVE_REDIRECT_URI,
      scope: OFFICIAL_LIVE_SCOPE,
    });

    const tokenRes = await fetch('https://login.live.com/oauth20_token.srf', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT,
      },
      body: body.toString(),
    });

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(
        tokenData.error_description ||
          tokenData.error ||
          `Microsoft token exchange failed (${tokenRes.status}).`
      );
    }

    const authResult = await authenticateXboxAndMinecraft(
      tokenData.access_token,
      'live'
    );

    return finalizeMicrosoftAccountSession({
      ...authResult,
      msRefreshToken: tokenData.refresh_token,
      oauthFlow: 'live',
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Microsoft sign-in failed.';
    recordMicrosoftAuthEvent({ ok: false, error: msg });
    throw err;
  }
}

/**
 * Returns live Minecraft access token and XUID for launching, automatically
 * refreshing expired official Microsoft sessions using stored refresh tokens.
 */
export async function getStoredMcAuthCredentials(
  accountId?: string | null
): Promise<{ accessToken: string | null; xuid: string }> {
  try {
    const store = readTokenStore();
    const entry = accountId ? store[accountId] || store.legacy : store.legacy;
    if (!entry) return { accessToken: null, xuid: '0' };

    const expiresMs = entry.expiresAt ? new Date(entry.expiresAt).getTime() : 0;
    const isFresh =
      Boolean(entry.mcAccessToken) &&
      (!expiresMs || expiresMs - 5 * 60 * 1000 > Date.now());

    if (isFresh && entry.mcAccessToken) {
      return { accessToken: entry.mcAccessToken, xuid: entry.xuid || '0' };
    }

    // Attempt silent refresh using stored Microsoft refresh_token
    if (entry.msRefreshToken && accountId) {
      const flow = entry.oauthFlow || 'live';
      let msAccessToken: string | undefined;
      let nextRefreshToken: string | undefined = entry.msRefreshToken;

      if (flow === 'live') {
        const res = await fetch('https://login.live.com/oauth20_token.srf', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': USER_AGENT,
          },
          body: new URLSearchParams({
            client_id: OFFICIAL_LIVE_CLIENT_ID,
            refresh_token: entry.msRefreshToken,
            grant_type: 'refresh_token',
            redirect_uri: OFFICIAL_LIVE_REDIRECT_URI,
            scope: OFFICIAL_LIVE_SCOPE,
          }).toString(),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            access_token?: string;
            refresh_token?: string;
          };
          msAccessToken = json.access_token;
          if (json.refresh_token) nextRefreshToken = json.refresh_token;
        }
      } else if (MS_CLIENT_ID) {
        const res = await fetch(
          'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': USER_AGENT,
            },
            body: new URLSearchParams({
              client_id: MS_CLIENT_ID,
              refresh_token: entry.msRefreshToken,
              grant_type: 'refresh_token',
              scope: 'XboxLive.signin offline_access',
            }).toString(),
          }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            access_token?: string;
            refresh_token?: string;
          };
          msAccessToken = json.access_token;
          if (json.refresh_token) nextRefreshToken = json.refresh_token;
        }
      }

      if (msAccessToken) {
        const refreshed = await authenticateXboxAndMinecraft(msAccessToken, flow);
        finalizeMicrosoftAccountSession({
          ...refreshed,
          msRefreshToken: nextRefreshToken,
          oauthFlow: flow,
        });
        return { accessToken: refreshed.mcAccessToken, xuid: refreshed.xuid };
      }
    }

    if (entry.mcAccessToken && (!expiresMs || expiresMs > Date.now())) {
      return { accessToken: entry.mcAccessToken, xuid: entry.xuid || '0' };
    }
    return { accessToken: null, xuid: entry.xuid || '0' };
  } catch {
    return { accessToken: null, xuid: '0' };
  }
}

export function getStoredMcAccessToken(accountId?: string | null): string | null {
  try {
    const store = readTokenStore();
    const entry = accountId ? store[accountId] || store.legacy : store.legacy;
    if (!entry?.mcAccessToken) return null;
    if (entry.expiresAt && new Date(entry.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    return entry.mcAccessToken;
  } catch {
    return null;
  }
}

function computeOfflineUuid(username: string): string {
  const hash = crypto
    .createHash('md5')
    .update(`OfflinePlayer:${username}`)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return formatUuid(hash.toString('hex'));
}

/**
 * Initiates official Microsoft OAuth2 Device Code Flow (optional Azure MS_CLIENT_ID flow).
 */
export async function startMicrosoftDeviceCode(): Promise<DeviceCodeResponse> {
  if (!MS_CLIENT_ID) {
    throw new Error(
      'Device Code flow requires MS_CLIENT_ID in environment secrets. Use "Sign in with Microsoft (Official)" above without needing MS_CLIENT_ID.'
    );
  }

  const body = new URLSearchParams({
    client_id: MS_CLIENT_ID,
    scope: 'XboxLive.signin offline_access',
  });

  const res = await fetch(
    'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Microsoft Device Code error (${res.status}): ${txt}`);
  }

  return (await res.json()) as DeviceCodeResponse;
}

/**
 * Polls Microsoft OAuth2 Device Code token endpoint and completes Xbox Live -> XSTS -> Minecraft Services.
 */
export async function pollMicrosoftDeviceCode(
  deviceCode: string
): Promise<{
  status: 'pending' | 'authorized';
  account?: AccountSession;
  accounts?: AccountSession[];
  activeAccountId?: string | null;
}> {
  if (!MS_CLIENT_ID) {
    throw new Error('MS_CLIENT_ID is not configured.');
  }

  const tokenBody = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    client_id: MS_CLIENT_ID,
    device_code: deviceCode,
  });

  const tokenRes = await fetch(
    'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    }
  );

  const tokenData = (await tokenRes.json()) as {
    error?: string;
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };

  if (!tokenRes.ok) {
    if (tokenData.error === 'authorization_pending' || tokenData.error === 'slow_down') {
      return { status: 'pending' };
    }
    throw new Error(tokenData.error || 'Microsoft authentication failed');
  }

  const msAccessToken = tokenData.access_token;
  if (!msAccessToken) {
    throw new Error('Missing Microsoft access token');
  }

  const authResult = await authenticateXboxAndMinecraft(msAccessToken, 'device');
  const nextState = finalizeMicrosoftAccountSession({
    ...authResult,
    msRefreshToken: tokenData.refresh_token,
    oauthFlow: 'device',
  });

  return {
    status: 'authorized',
    account: nextState.account || undefined,
    accounts: nextState.accounts,
    activeAccountId: nextState.activeAccountId,
  };
}

/**
 * Looks up a genuine Minecraft Java profile via official Mojang API (public UUID/skin lookup, no password).
 */
export async function verifyMojangUsername(username: string): Promise<ClientAppState> {
  const clean = username.trim();
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(clean)) {
    throw new Error('Minecraft usernames must be 3–16 characters (letters, numbers, underscores).');
  }

  try {
    const res = await fetch(
      `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(clean)}`
    );
    if (res.ok) {
      const data = (await res.json()) as { id: string; name: string };
      const formattedUuid = formatUuid(data.id);
      const session: AccountSession = {
        id: `mojang-${formattedUuid}`,
        type: 'mojang_verified',
        username: data.name,
        uuid: formattedUuid,
        skinUrl: `https://mc-heads.net/avatar/${data.id}/64`,
        authenticatedAt: new Date().toISOString(),
      };
      return upsertAccountInState(session);
    }
  } catch {
    // Fallback to deterministic offline UUID if Mojang API is unreachable
  }

  return createOfflineAccount(clean);
}

/**
 * Creates an instant Offline Minecraft account using deterministic OfflinePlayer UUIDv3.
 */
export function createOfflineAccount(username: string): ClientAppState {
  const clean = username.trim();
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(clean)) {
    throw new Error('Offline usernames must be 3–16 characters (letters, numbers, underscores).');
  }

  const offlineUuid = computeOfflineUuid(clean);
  const session: AccountSession = {
    id: `offline-${clean.toLowerCase()}`,
    type: 'offline',
    username: clean,
    uuid: offlineUuid,
    skinUrl: `https://mc-heads.net/avatar/${encodeURIComponent(clean)}/64`,
    authenticatedAt: new Date().toISOString(),
  };
  return upsertAccountInState(session);
}

/**
 * Signs in with a Modrinth account using either a Personal Access Token (verified via /v2/user)
 * or a Modrinth username lookup (/v2/user/<username>). Token is kept only server-side.
 */
export async function loginModrinthAccount(params: {
  token?: string;
  username?: string;
}): Promise<ClientAppState> {
  const token = params.token?.trim();
  const username = params.username?.trim();

  if (!token && !username) {
    throw new Error('Enter a Modrinth username or Personal Access Token.');
  }

  let mrUser: {
    id: string;
    username: string;
    name?: string | null;
    avatar_url?: string | null;
    role?: string;
  };

  if (token) {
    const res = await fetch('https://api.modrinth.com/v2/user', {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        Authorization: token,
      },
    });
    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? 'Invalid or expired Modrinth Personal Access Token.'
          : `Modrinth authentication failed (${res.status}).`
      );
    }
    mrUser = (await res.json()) as typeof mrUser;
  } else {
    const safeUser = username!.replace(/[^a-zA-Z0-9_-]/g, '');
    if (safeUser.length < 2) {
      throw new Error('Invalid Modrinth username.');
    }
    const res = await fetch(
      `https://api.modrinth.com/v2/user/${encodeURIComponent(safeUser)}`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? `Modrinth user "${safeUser}" was not found.`
          : `Modrinth lookup failed (${res.status}).`
      );
    }
    mrUser = (await res.json()) as typeof mrUser;
  }

  const mcSafeName = mrUser.username.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16) || 'ModrinthPlayer';
  const accountId = `modrinth-${mrUser.id}`;
  const session: AccountSession = {
    id: accountId,
    type: 'modrinth',
    username: mcSafeName,
    uuid: computeOfflineUuid(mcSafeName),
    skinUrl:
      mrUser.avatar_url ||
      `https://mc-heads.net/avatar/${encodeURIComponent(mcSafeName)}/64`,
    modrinthId: mrUser.id,
    modrinthRole: mrUser.role || 'developer',
    authenticatedAt: new Date().toISOString(),
  };

  if (token) {
    saveAccountToken(accountId, { modrinthToken: token });
  }

  return upsertAccountInState(session);
}

export function switchActiveAccount(accountId: string): ClientAppState | null {
  return switchActiveAccountInState(accountId);
}

export function deleteAccount(accountId: string): ClientAppState | null {
  removeAccountToken(accountId);
  return deleteAccountInState(accountId);
}

export function updateAccountAvatar(
  accountId: string,
  customAvatarUrl: string | null
): ClientAppState | null {
  const sanitized = validateImageDataUrl(customAvatarUrl);
  return updateAccountAvatarInState(accountId, sanitized);
}

export function logoutAccount(): void {
  setAccountInState(null);
}

function formatUuid(raw: string): string {
  const clean = raw.replace(/-/g, '');
  if (clean.length !== 32) return raw;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}
