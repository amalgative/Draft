/**
 * HTTP client for Amalgative Server `/auth/*` self-hosted identity endpoints
 * (Email OTP, OIDC SSO, and vouched `ams_...` session tokens).
 *
 * Intentionally i18n-free (`src/net/` reports facts/errors; callers translate).
 */

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type ServerAuthMode = "off" | "optional" | "required";

export interface ServerAuthConfig {
  readonly mode: ServerAuthMode;
  readonly emailEnabled: boolean;
  readonly oidcEnabled: boolean;
  readonly oidcIssuer?: string;
  readonly allowedDomains: readonly string[];
  readonly sessionTtlHours: number;
  readonly legacyJoinAllowed: boolean;
}

export interface ServerCloudCapabilities {
  readonly enabled: boolean;
  readonly provider?: string;
  readonly oidcRoleMapping?: boolean;
  readonly largeBlobOffload?: boolean;
  readonly projectHub?: boolean;
  readonly mentions?: boolean;
}

export interface ServerResumableUploadInfo {
  readonly enabled: boolean;
  readonly endpoint: string;
  readonly maxChunkBytes: number;
}

export interface ServerDeepLinkInfo {
  readonly enabled: boolean;
  readonly openPath: string;
  readonly scheme: string;
}

export type OpenResourceKind = "planroom" | "huddle" | "draft_space" | "sequence_room";

export interface ParsedOpenResourceUri {
  readonly kind: OpenResourceKind;
  readonly id: string;
  readonly code?: string;
  readonly label?: string;
  readonly serverUrl?: string;
}

export type ServerServiceKey =
  | "redline"
  | "draft"
  | "sequence"
  | "mailDav"
  | "mailShares"
  | "mailAutoReply"
  | "mcp"
  | "pkiRelay";

export type ServerServicesSnapshot = Readonly<Partial<Record<ServerServiceKey, boolean>>>;

export interface ServerInfo {
  readonly version: string;
  readonly product?: string;
  readonly connectUri?: string;
  readonly resumableUploads?: ServerResumableUploadInfo;
  readonly deepLinks?: ServerDeepLinkInfo;
  readonly cloud?: ServerCloudCapabilities;
  readonly services?: ServerServicesSnapshot;
}

export interface ParsedConnectUri {
  readonly serverUrl: string;
  readonly pkiPath?: string;
}

export interface ServerAuthSessionInfo {
  readonly id?: string;
  readonly identity: string;
  readonly provider?: string;
  readonly createdAt?: number;
  readonly expiresAt?: number;
}

export interface ServerAuthActiveSession extends ServerAuthSessionInfo {
  readonly id: string;
  readonly name?: string;
  readonly lastSeen?: number;
  readonly revokedAt?: number | null;
  readonly current: boolean;
}

export interface StoredServerSession {
  readonly baseUrl: string;
  readonly token: string;
  readonly identity: string;
  readonly provider?: string;
  readonly expiresAt?: number;
}

export class ServerHttpError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    message = `HTTP ${status}: ${reason}`,
    readonly service?: string,
  ) {
    super(message);
    this.name = "ServerHttpError";
  }
}

/** Parse an `amalgative://connect?url=...[&pki=/pki]` one-click pairing URI. */
export function parseConnectUri(raw: string): ParsedConnectUri | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol.toLowerCase() !== "amalgative:") return null;
  const host = parsed.hostname.toLowerCase();
  const pathPart = parsed.pathname.replace(/^\/+/, "").toLowerCase();
  const isConnectTarget =
    host === "connect" && (pathPart === "" || pathPart === "/");
  const isSlashConnectTarget = host === "" && pathPart === "connect";
  if (!isConnectTarget && !isSlashConnectTarget) return null;

  const targetRaw = parsed.searchParams.get("url")?.trim();
  if (!targetRaw) return null;
  let targetUrl: URL;
  try {
    targetUrl = new URL(targetRaw);
  } catch {
    return null;
  }
  const proto = targetUrl.protocol.toLowerCase();
  if (proto !== "http:" && proto !== "https:" && proto !== "ws:" && proto !== "wss:") {
    return null;
  }
  const pkiRaw = parsed.searchParams.get("pki")?.trim();
  return {
    serverUrl: wsToHttpBase(targetUrl.toString()),
    ...(pkiRaw ? { pkiPath: pkiRaw } : {}),
  };
}

const OPEN_RESOURCE_KINDS = new Set<string>([
  "planroom",
  "huddle",
  "draft_space",
  "sequence_room",
]);

/** Parse an `amalgative://open?kind=...&id=...` or `amalgative-draft://open?...` deep link. */
export function parseOpenResourceUri(raw: string): ParsedOpenResourceUri | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const proto = parsed.protocol.toLowerCase();
  if (proto !== "amalgative:" && proto !== "amalgative-draft:") return null;
  const host = parsed.hostname.toLowerCase();
  const pathPart = parsed.pathname.replace(/^\/+/, "").toLowerCase();
  const isOpenTarget = host === "open" && (pathPart === "" || pathPart === "/");
  const isSlashOpenTarget = host === "" && pathPart === "open";
  if (!isOpenTarget && !isSlashOpenTarget) return null;

  const kind = parsed.searchParams.get("kind")?.trim() ?? "";
  const id = parsed.searchParams.get("id")?.trim() ?? "";
  if (!OPEN_RESOURCE_KINDS.has(kind) || !id) return null;

  const code = parsed.searchParams.get("code")?.trim() || undefined;
  const label = parsed.searchParams.get("label")?.trim() || undefined;
  const urlRaw = parsed.searchParams.get("url")?.trim();
  let serverUrl: string | undefined;
  if (urlRaw) {
    try {
      const target = new URL(urlRaw);
      const tProto = target.protocol.toLowerCase();
      if (tProto === "http:" || tProto === "https:" || tProto === "ws:" || tProto === "wss:") {
        serverUrl = wsToHttpBase(target.toString());
      }
    } catch {
      serverUrl = undefined;
    }
  }

  return {
    kind: kind as OpenResourceKind,
    id,
    ...(code ? { code } : {}),
    ...(label ? { label } : {}),
    ...(serverUrl ? { serverUrl } : {}),
  };
}

/** True when an error is an HTTP 413 storage quota rejection from Amalgative Server. */
export function isStorageQuotaError(err: unknown): err is ServerHttpError {
  return err instanceof ServerHttpError && err.status === 413;
}

/** True when an error is an HTTP 503 live-service-disabled rejection (Server v0.2.17+). */
export function isServiceDisabledError(err: unknown): err is ServerHttpError {
  return (
    err instanceof ServerHttpError &&
    err.status === 503 &&
    (err.reason.toLowerCase().includes("service disabled") || typeof err.service === "string")
  );
}

/** Check whether a server service is enabled (defaults `true` on servers older than v0.2.17). */
export function isServiceEnabled(
  info: ServerInfo | null | undefined,
  service: ServerServiceKey,
): boolean {
  const val = info?.services?.[service];
  return val !== false;
}

/** Normalize a WebSocket or HTTP server URL to an HTTP origin/base with no trailing slash. */
export function wsToHttpBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("wss://")) return `https://${trimmed.slice(6)}`;
  if (trimmed.startsWith("ws://")) return `http://${trimmed.slice(5)}`;
  if (!/^https?:\/\//i.test(trimmed)) return `http://${trimmed}`;
  return trimmed;
}

/** Normalize an HTTP or WebSocket server URL to a WS base with no trailing slash. */
export function httpToWsBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("https://")) return `wss://${trimmed.slice(8)}`;
  if (trimmed.startsWith("http://")) return `ws://${trimmed.slice(7)}`;
  if (!/^wss?:\/\//i.test(trimmed)) return `ws://${trimmed}`;
  return trimmed;
}

/** Build the Server `/login` browser handoff URL with an optional `app_redirect` callback URI. */
export function buildBrowserLoginUrl(serverUrl: string, appRedirect?: string): string {
  const base = wsToHttpBase(serverUrl);
  if (!appRedirect?.trim()) return `${base}/login`;
  const qs = new URLSearchParams({ app_redirect: appRedirect.trim() });
  return `${base}/login?${qs.toString()}`;
}

/** Extract an `ams_...` session token pasted raw, as `#token=...`, or inside a full redirect URI. */
export function extractTokenFromRedirect(raw: string): string {
  const trimmed = raw.trim();
  const hashIdx = trimmed.indexOf("#");
  if (hashIdx >= 0) {
    const fromHash = new URLSearchParams(trimmed.slice(hashIdx + 1)).get("token");
    if (fromHash) return fromHash.trim();
  }
  const queryIdx = trimmed.indexOf("?");
  if (queryIdx >= 0) {
    const fromQuery = new URLSearchParams(trimmed.slice(queryIdx + 1)).get("token");
    if (fromQuery) return fromQuery.trim();
  }
  return trimmed;
}

/** Parse a JSON response or throw `ServerHttpError` with the server's `reason`/`error`. */
export async function readJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { reason: text };
    }
  }
  if (!res.ok) {
    const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    const reason =
      typeof obj.reason === "string"
        ? obj.reason
        : typeof obj.error === "string"
          ? obj.error
          : `http_${res.status}`;
    const service = typeof obj.service === "string" ? obj.service : undefined;
    throw new ServerHttpError(res.status, reason, `HTTP ${res.status}: ${reason}`, service);
  }
  return parsed as T;
}

/** Inspect server auth configuration (`GET /auth/config`). */
export async function getServerAuthConfig(
  serverUrl: string,
  fetchFn: FetchLike = fetch,
): Promise<ServerAuthConfig> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/config`, { method: "GET" });
  return readJsonResponse<ServerAuthConfig>(res);
}

/** Start Email OTP + magic-link sign-in (`POST /auth/email/start`). */
export async function startEmailAuth(
  serverUrl: string,
  email: string,
  fetchFn: FetchLike = fetch,
): Promise<{ ok: boolean; challengeId: string; expiresInSec: number; expiresAt: number }> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/email/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim() }),
  });
  const data = await readJsonResponse<{
    ok: boolean;
    challengeId: string;
    expiresInSec?: number;
    expiresAt?: number;
  }>(res);
  const now = Date.now();
  const expiresAt =
    typeof data.expiresAt === "number"
      ? data.expiresAt
      : now + (typeof data.expiresInSec === "number" ? data.expiresInSec * 1000 : 600_000);
  const expiresInSec =
    typeof data.expiresInSec === "number"
      ? data.expiresInSec
      : Math.max(0, Math.round((expiresAt - now) / 1000));
  return {
    ok: data.ok,
    challengeId: data.challengeId,
    expiresInSec,
    expiresAt,
  };
}

/** Verify a 6-digit email OTP code and obtain a vouched `ams_...` token (`POST /auth/email/verify`). */
export async function verifyEmailAuth(
  serverUrl: string,
  req: { challengeId: string; email: string; code: string },
  fetchFn: FetchLike = fetch,
): Promise<{ ok: boolean; token: string; session: ServerAuthSessionInfo }> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/email/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      challengeId: req.challengeId,
      email: req.email.trim(),
      code: req.code.trim(),
    }),
  });
  return readJsonResponse<{ ok: boolean; token: string; session: ServerAuthSessionInfo }>(res);
}

/** Request the OIDC authorize URL (`GET /auth/oidc/start?format=json`). */
export async function startOidcAuth(
  serverUrl: string,
  redirect?: string,
  fetchFn: FetchLike = fetch,
): Promise<{ authorizeUrl: string; state: string }> {
  const base = wsToHttpBase(serverUrl);
  const qs = new URLSearchParams({ format: "json" });
  if (redirect) qs.set("redirect", redirect);
  const res = await fetchFn(`${base}/auth/oidc/start?${qs.toString()}`, { method: "GET" });
  return readJsonResponse<{ authorizeUrl: string; state: string }>(res);
}

/** Verify an `ams_...` bearer token (`GET /auth/session`). */
export async function getServerAuthSession(
  serverUrl: string,
  token: string,
  fetchFn: FetchLike = fetch,
): Promise<ServerAuthSessionInfo> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/session`, {
    method: "GET",
    headers: { authorization: `Bearer ${token.trim()}` },
  });
  const data = await readJsonResponse<{ session?: ServerAuthSessionInfo } & ServerAuthSessionInfo>(res);
  return data.session ?? { identity: data.identity, provider: data.provider, expiresAt: data.expiresAt };
}

/** List active sessions for the signed-in identity (`GET /auth/sessions`). */
export async function listServerAuthSessions(
  serverUrl: string,
  token: string,
  fetchFn: FetchLike = fetch,
): Promise<readonly ServerAuthActiveSession[]> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/sessions`, {
    method: "GET",
    headers: { authorization: `Bearer ${token.trim()}` },
  });
  const data = await readJsonResponse<{ ok: boolean; sessions?: ServerAuthActiveSession[] }>(res);
  return data.sessions ?? [];
}

/** Revoke an active `ams_...` session on the server (`POST /auth/logout`). */
export async function logoutServerAuth(
  serverUrl: string,
  token: string,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/logout`, {
    method: "POST",
    headers: { authorization: `Bearer ${token.trim()}` },
  });
  await readJsonResponse<{ ok: boolean }>(res);
}

/** Revoke all other sessions for the signed-in identity (`POST /auth/logout-others`). */
export async function logoutOtherServerSessions(
  serverUrl: string,
  token: string,
  fetchFn: FetchLike = fetch,
): Promise<{ ok: boolean; revoked: number }> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/auth/logout-others`, {
    method: "POST",
    headers: { authorization: `Bearer ${token.trim()}` },
  });
  return readJsonResponse<{ ok: boolean; revoked: number }>(res);
}

const STORAGE_KEY = "amalgative.draft.serverAuth.v1";
const memoryFallback = new Map<string, StoredServerSession>();
const authListeners = new Set<() => void>();

/** Subscribe to stored server-session changes (Sign In / Sign Out). */
export function onServerAuthChange(fn: () => void): () => void {
  authListeners.add(fn);
  return () => {
    authListeners.delete(fn);
  };
}

function notifyAuthListeners(): void {
  for (const fn of authListeners) fn();
}

function readStore(): Record<string, StoredServerSession> {
  try {
    const raw = typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") return parsed as Record<string, StoredServerSession>;
    }
  } catch {
    // Fall back to in-memory map in headless/restricted environments.
  }
  return Object.fromEntries(memoryFallback.entries());
}

function writeStore(data: Record<string, StoredServerSession>): void {
  memoryFallback.clear();
  for (const [k, v] of Object.entries(data)) memoryFallback.set(k, v);
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }
  } catch {
    // Headless test environment without localStorage.
  }
}

export function getStoredServerSession(serverUrl: string): StoredServerSession | null {
  const key = wsToHttpBase(serverUrl);
  const s = readStore()[key];
  if (!s) return null;
  if (s.expiresAt !== undefined && Date.now() >= s.expiresAt) {
    clearStoredServerSession(serverUrl);
    return null;
  }
  return s;
}

export function setStoredServerSession(serverUrl: string, session: StoredServerSession): void {
  const key = wsToHttpBase(serverUrl);
  const map = readStore();
  map[key] = { ...session, baseUrl: key };
  writeStore(map);
  notifyAuthListeners();
}

export function clearStoredServerSession(serverUrl: string): void {
  const key = wsToHttpBase(serverUrl);
  const map = readStore();
  delete map[key];
  writeStore(map);
  notifyAuthListeners();
}

/**
 * Fetch `GET /info` from an Amalgative Server, treating `capabilities.cloud` as
 * strictly optional/additive so self-hosted open-core servers omit it cleanly.
 */
export async function fetchServerInfo(
  serverUrl: string,
  fetchFn: FetchLike = fetch,
): Promise<ServerInfo | null> {
  try {
    const base = wsToHttpBase(serverUrl);
    const res = await fetchFn(`${base}/info`, { method: "GET" });
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return null;
    const version = typeof raw.version === "string" ? raw.version : "unknown";
    const product = typeof raw.product === "string" ? raw.product : undefined;
    const connectUri = typeof raw.connectUri === "string" && raw.connectUri.trim() ? raw.connectUri.trim() : undefined;
    let resumableUploads: ServerResumableUploadInfo | undefined;
    if (raw.resumableUploads && typeof raw.resumableUploads === "object") {
      const ru = raw.resumableUploads as Record<string, unknown>;
      resumableUploads = {
        enabled: ru.enabled !== false,
        endpoint: typeof ru.endpoint === "string" && ru.endpoint.trim() ? ru.endpoint.trim() : "/uploads",
        maxChunkBytes:
          typeof ru.maxChunkBytes === "number" && Number.isFinite(ru.maxChunkBytes) && ru.maxChunkBytes > 0
            ? ru.maxChunkBytes
            : 8 * 1024 * 1024,
      };
    }
    let deepLinks: ServerDeepLinkInfo | undefined;
    if (raw.deepLinks && typeof raw.deepLinks === "object") {
      const dl = raw.deepLinks as Record<string, unknown>;
      deepLinks = {
        enabled: dl.enabled !== false,
        openPath: typeof dl.openPath === "string" && dl.openPath.trim() ? dl.openPath.trim() : "/open/resource",
        scheme: typeof dl.scheme === "string" && dl.scheme.trim() ? dl.scheme.trim() : "amalgative://open",
      };
    }
    const caps = raw.capabilities;
    let cloud: ServerCloudCapabilities | undefined;
    if (caps && typeof caps === "object") {
      const c = (caps as Record<string, unknown>).cloud;
      if (c && typeof c === "object") {
        const co = c as Record<string, unknown>;
        cloud = {
          enabled: co.enabled !== false,
          ...(typeof co.provider === "string" ? { provider: co.provider } : {}),
          ...(typeof co.oidcRoleMapping === "boolean" ? { oidcRoleMapping: co.oidcRoleMapping } : {}),
          ...(typeof co.largeBlobOffload === "boolean" ? { largeBlobOffload: co.largeBlobOffload } : {}),
          ...(typeof co.projectHub === "boolean" ? { projectHub: co.projectHub } : {}),
          ...(typeof co.mentions === "boolean" ? { mentions: co.mentions } : {}),
        };
      }
    }
    let services: ServerServicesSnapshot | undefined;
    if (raw.services && typeof raw.services === "object") {
      const sv = raw.services as Record<string, unknown>;
      const next: Partial<Record<ServerServiceKey, boolean>> = {};
      const keys: readonly ServerServiceKey[] = [
        "redline",
        "draft",
        "sequence",
        "mailDav",
        "mailShares",
        "mailAutoReply",
        "mcp",
        "pkiRelay",
      ];
      for (const k of keys) {
        if (typeof sv[k] === "boolean") next[k] = sv[k];
      }
      if (Object.keys(next).length > 0) services = next;
    }
    return {
      version,
      ...(product ? { product } : {}),
      ...(connectUri ? { connectUri } : {}),
      ...(resumableUploads ? { resumableUploads } : {}),
      ...(deepLinks ? { deepLinks } : {}),
      ...(cloud ? { cloud } : {}),
      ...(services ? { services } : {}),
    };
  } catch {
    return null;
  }
}
