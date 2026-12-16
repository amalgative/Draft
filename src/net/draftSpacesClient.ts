import { readJsonResponse, wsToHttpBase, type FetchLike } from "./serverAuth";

/**
 * HTTP client for Amalgative Server `/draft-spaces*` endpoints:
 * - Project Spaces (`POST /draft-spaces`, `POST /draft-spaces/join`, `GET /draft-spaces/:id`)
 * - Member invites (`GET/POST /invites`, `POST /invites/remove`)
 * - Drawing rooms (`POST /drawings`)
 * - VCOMPACT checkpoints (`PUT/GET /drawings/:drawingId/checkpoint`)
 * - Content-addressed XREF/asset blobs (`PUT /assets`, `GET /assets/:assetId` with ETag / 304 cache)
 *
 * Intentionally i18n-free (`src/net/` reports facts/errors; callers translate).
 */

export type DraftSpaceMode = "invite" | "open";
export type DraftSpaceInviteRole = "view" | "edit" | "manage";
export type DraftSpaceRole = DraftSpaceInviteRole | "host";

export interface DraftSpaceDrawing {
  readonly spaceId: string;
  readonly drawingId: string;
  readonly name: string;
  readonly roomId: string;
  readonly createdBy: string;
  readonly createdAt: number;
}

export interface DraftSpaceAsset {
  readonly spaceId: string;
  readonly assetId: string;
  readonly name: string;
  readonly contentType: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly uploadedBy: string;
  readonly uploadedAt: number;
}

export interface DraftSpaceSummary {
  readonly spaceId: string;
  readonly title: string;
  readonly state: "open" | "deleted";
  readonly role: DraftSpaceRole;
  readonly mode: DraftSpaceMode;
  readonly openRole: "view" | "edit";
  readonly drawings: readonly DraftSpaceDrawing[];
  readonly assets: readonly DraftSpaceAsset[];
}

export interface DraftSpaceJoinResult {
  readonly spaceId: string;
  readonly title: string;
  readonly state: "open" | "deleted";
  readonly role: DraftSpaceRole;
  readonly mode: DraftSpaceMode;
  readonly ticket: string;
  readonly drawings: readonly DraftSpaceDrawing[];
  readonly assets: readonly DraftSpaceAsset[];
}

export interface DraftCheckpointRecord {
  readonly branch: string;
  readonly seq: number;
  readonly createdAt: number;
  readonly createdBy: string;
  readonly snapshot: Record<string, unknown>;
}

export interface DraftCheckpointResponse {
  readonly checkpoint: DraftCheckpointRecord;
  readonly tailDeltas: number;
}

export interface DraftSpaceInvite {
  readonly spaceId?: string;
  readonly email: string;
  readonly role: DraftSpaceInviteRole;
  readonly invitedAt?: number;
}

export interface CachedDraftAsset {
  readonly bytes: Uint8Array;
  readonly etag: string;
  readonly contentType: string;
}

export type DraftAssetCache = Map<string, CachedDraftAsset>;

export interface ClientCallOpts {
  readonly fetchFn?: FetchLike;
}

/** Lowercase SHA-256 hex digest using Web Crypto. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export async function createDraftSpace(
  serverUrl: string,
  req: {
    title: string;
    identity: string;
    hostCode?: string;
    mode?: DraftSpaceMode;
    openRole?: "view" | "edit";
    password?: string;
    adminToken?: string;
  },
  opts: ClientCallOpts = {},
): Promise<{ spaceId: string; code: string; hostKey: string }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (req.adminToken) headers.authorization = `Bearer ${req.adminToken}`;
  const res = await fetchFn(`${base}/draft-spaces`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: req.title,
      identity: req.identity,
      ...(req.hostCode ? { hostCode: req.hostCode } : {}),
      ...(req.mode ? { mode: req.mode } : {}),
      ...(req.openRole ? { openRole: req.openRole } : {}),
      ...(req.password ? { password: req.password } : {}),
    }),
  });
  return readJsonResponse<{ spaceId: string; code: string; hostKey: string }>(res);
}

export async function joinDraftSpace(
  serverUrl: string,
  req: { code: string; identity: string; password?: string; hostKey?: string },
  opts: ClientCallOpts = {},
): Promise<DraftSpaceJoinResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  return readJsonResponse<DraftSpaceJoinResult>(res);
}

export async function getDraftSpace(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  opts: ClientCallOpts = {},
): Promise<DraftSpaceSummary> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/${encodeURIComponent(spaceId)}`, {
    method: "GET",
    headers: bearer(ticket),
  });
  return readJsonResponse<DraftSpaceSummary>(res);
}

export async function createDraftSpaceDrawing(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  name: string,
  opts: ClientCallOpts = {},
): Promise<DraftSpaceDrawing> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/${encodeURIComponent(spaceId)}/drawings`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(ticket) },
    body: JSON.stringify({ name }),
  });
  return readJsonResponse<DraftSpaceDrawing>(res);
}

export async function listDraftSpaceInvites(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  opts: ClientCallOpts = {},
): Promise<{ mode: DraftSpaceMode; openRole: "view" | "edit"; invites: readonly DraftSpaceInvite[] }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/${encodeURIComponent(spaceId)}/invites`, {
    method: "GET",
    headers: bearer(ticket),
  });
  return readJsonResponse(res);
}

export async function inviteToDraftSpace(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  req: { email: string; role: DraftSpaceInviteRole },
  opts: ClientCallOpts = {},
): Promise<{ email: string; role: DraftSpaceInviteRole }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/${encodeURIComponent(spaceId)}/invites`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(ticket) },
    body: JSON.stringify(req),
  });
  return readJsonResponse(res);
}

export async function removeDraftSpaceInvite(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  email: string,
  opts: ClientCallOpts = {},
): Promise<{ removed: string }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/${encodeURIComponent(spaceId)}/invites/remove`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(ticket) },
    body: JSON.stringify({ email }),
  });
  return readJsonResponse(res);
}

export async function putDraftCheckpoint(
  serverUrl: string,
  spaceId: string,
  drawingId: string,
  ticket: string,
  req: { branch: string; seq: number; snapshot: Record<string, unknown> },
  opts: ClientCallOpts = {},
): Promise<{ spaceId: string; drawingId: string; roomId: string; branch: string; seq: number; createdAt: number; createdBy: string }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(
    `${base}/draft-spaces/${encodeURIComponent(spaceId)}/drawings/${encodeURIComponent(drawingId)}/checkpoint`,
    {
      method: "PUT",
      headers: { "content-type": "application/json", ...bearer(ticket) },
      body: JSON.stringify(req),
    },
  );
  return readJsonResponse(res);
}

export async function getDraftCheckpoint(
  serverUrl: string,
  spaceId: string,
  drawingId: string,
  ticket: string,
  branch = "main",
  opts: ClientCallOpts = {},
): Promise<DraftCheckpointResponse | null> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(
    `${base}/draft-spaces/${encodeURIComponent(spaceId)}/drawings/${encodeURIComponent(drawingId)}/checkpoint?branch=${encodeURIComponent(branch)}`,
    {
      method: "GET",
      headers: bearer(ticket),
    },
  );
  if (res.status === 404) return null;
  return readJsonResponse<DraftCheckpointResponse>(res);
}

export async function uploadDraftSpaceAsset(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  asset: { name: string; bytes: Uint8Array; contentType?: string },
  opts: ClientCallOpts = {},
): Promise<DraftSpaceAsset> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const sha256 = await sha256Hex(asset.bytes);
  const qs = new URLSearchParams({
    name: asset.name,
    sha256,
    contentType: asset.contentType ?? "application/octet-stream",
  });
  const bodyCopy = new Uint8Array(asset.bytes.byteLength);
  bodyCopy.set(asset.bytes);
  const res = await fetchFn(
    `${base}/draft-spaces/${encodeURIComponent(spaceId)}/assets?${qs.toString()}`,
    {
      method: "PUT",
      headers: {
        ...bearer(ticket),
        "content-type": asset.contentType ?? "application/octet-stream",
      },
      body: bodyCopy.buffer,
    },
  );
  return readJsonResponse<DraftSpaceAsset>(res);
}

export async function fetchDraftSpaceAsset(
  serverUrl: string,
  spaceId: string,
  assetId: string,
  ticket: string,
  cache?: DraftAssetCache,
  opts: ClientCallOpts = {},
): Promise<CachedDraftAsset & { fromCache: boolean }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const cacheKey = `${base}/${spaceId}/${assetId}`;
  const cached = cache?.get(cacheKey);
  const headers: Record<string, string> = { ...bearer(ticket) };
  if (cached?.etag) headers["if-none-match"] = cached.etag;

  let res = await fetchFn(
    `${base}/draft-spaces/${encodeURIComponent(spaceId)}/assets/${encodeURIComponent(assetId)}`,
    {
      method: "GET",
      headers,
      redirect: "follow",
    },
  );
  // Support custom/mocked FetchLike implementations that surface 302/307 without auto-following.
  if ((res.status === 302 || res.status === 307) && res.headers.get("location")) {
    const targetUrl = res.headers.get("location")!;
    res = await fetchFn(targetUrl, { method: "GET", redirect: "follow" });
  }
  if (res.status === 304 && cached) {
    return { ...cached, fromCache: true };
  }
  if (!res.ok) {
    await readJsonResponse(res);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const etag = res.headers.get("etag") ?? `"${await sha256Hex(bytes)}"`;
  const contentType = res.headers.get("content-type") ?? "application/octet-stream";
  const entry: CachedDraftAsset = { bytes, etag, contentType };
  cache?.set(cacheKey, entry);
  return { ...entry, fromCache: false };
}

export async function deleteDraftSpace(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  opts: ClientCallOpts = {},
): Promise<{ deleted: boolean }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/draft-spaces/${encodeURIComponent(spaceId)}/delete`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(ticket) },
    body: JSON.stringify({}),
  });
  return readJsonResponse(res);
}
