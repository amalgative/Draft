import { readJsonResponse, ServerHttpError, wsToHttpBase, type FetchLike } from "./serverAuth";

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

export interface ResumableUploadProgress {
  readonly uploadId: string;
  readonly uploadedBytes: number;
  readonly totalBytes: number;
}

export interface UploadAssetOpts extends ClientCallOpts {
  readonly resumable?: boolean | "auto";
  readonly chunkThresholdBytes?: number;
  readonly onProgress?: (progress: ResumableUploadProgress) => void;
  readonly signal?: AbortSignal;
}

export const DEFAULT_RESUMABLE_THRESHOLD_BYTES = 4 * 1024 * 1024;
const DEFAULT_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_OFFSET_RESYNCS = 5;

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

function makeAbortError(): Error {
  const err = new Error("Upload aborted");
  err.name = "AbortError";
  return err;
}

/**
 * Upload a Draft Space XREF/asset via Amalgative Server v0.2.11+ resumable
 * chunked uploads (`POST /uploads` -> `PATCH /uploads/:id` with
 * `X-Upload-Offset` & `409 expectedOffset` recovery -> `POST /uploads/:id/commit`).
 */
export async function uploadDraftSpaceAssetResumable(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  asset: { name: string; bytes: Uint8Array; contentType?: string },
  opts: UploadAssetOpts = {},
): Promise<DraftSpaceAsset> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const contentType = asset.contentType ?? "application/octet-stream";
  const totalBytes = asset.bytes.byteLength;
  const sha256 = await sha256Hex(asset.bytes);

  const initRes = await fetchFn(`${base}/uploads`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer(ticket) },
    body: JSON.stringify({
      target: "draft-asset",
      targetId: spaceId,
      name: asset.name,
      contentType,
      totalBytes,
      sha256,
    }),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  const initData = await readJsonResponse<{
    uploadId: string;
    chunkSize?: number;
    maxChunkBytes?: number;
    offset?: number;
  }>(initRes);

  const uploadId = initData.uploadId;
  const rawChunk =
    typeof initData.chunkSize === "number" && Number.isFinite(initData.chunkSize) && initData.chunkSize > 0
      ? initData.chunkSize
      : DEFAULT_UPLOAD_CHUNK_BYTES;
  const chunkSize =
    typeof initData.maxChunkBytes === "number" && Number.isFinite(initData.maxChunkBytes) && initData.maxChunkBytes > 0
      ? Math.min(rawChunk, initData.maxChunkBytes)
      : rawChunk;
  let offset =
    typeof initData.offset === "number" && Number.isFinite(initData.offset) && initData.offset >= 0
      ? initData.offset
      : 0;

  let resyncs = 0;
  const encodedId = encodeURIComponent(uploadId);

  while (offset < totalBytes) {
    if (opts.signal?.aborted) {
      await fetchFn(`${base}/uploads/${encodedId}`, {
        method: "DELETE",
        headers: bearer(ticket),
      }).catch(() => {});
      throw makeAbortError();
    }
    const end = Math.min(totalBytes, offset + chunkSize);
    const slice = asset.bytes.slice(offset, end);
    const patchRes = await fetchFn(`${base}/uploads/${encodedId}`, {
      method: "PATCH",
      headers: {
        ...bearer(ticket),
        "content-type": "application/octet-stream",
        "x-upload-offset": String(offset),
      },
      body: slice.buffer,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });

    if (patchRes.status === 409) {
      const text = await patchRes.text();
      let parsed: Record<string, unknown> = {};
      if (text) {
        try {
          const maybe = JSON.parse(text) as unknown;
          if (maybe && typeof maybe === "object") parsed = maybe as Record<string, unknown>;
        } catch {
          parsed = { reason: text };
        }
      }
      const expectedOffset = parsed.expectedOffset;
      if (
        typeof expectedOffset === "number" &&
        Number.isFinite(expectedOffset) &&
        expectedOffset >= 0 &&
        expectedOffset <= totalBytes &&
        resyncs < MAX_OFFSET_RESYNCS
      ) {
        offset = expectedOffset;
        resyncs += 1;
        continue;
      }
      const reason =
        typeof parsed.reason === "string"
          ? parsed.reason
          : typeof parsed.error === "string"
            ? parsed.error
            : "offset_mismatch";
      throw new ServerHttpError(409, reason);
    }

    const patchData = await readJsonResponse<{ offset?: number }>(patchRes);
    const nextOffset =
      typeof patchData?.offset === "number" && Number.isFinite(patchData.offset)
        ? patchData.offset
        : end;
    offset = nextOffset;
    resyncs = 0;
    opts.onProgress?.({ uploadId, uploadedBytes: offset, totalBytes });
  }

  if (opts.signal?.aborted) {
    await fetchFn(`${base}/uploads/${encodedId}`, {
      method: "DELETE",
      headers: bearer(ticket),
    }).catch(() => {});
    throw makeAbortError();
  }

  const commitRes = await fetchFn(`${base}/uploads/${encodedId}/commit`, {
    method: "POST",
    headers: bearer(ticket),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  return readJsonResponse<DraftSpaceAsset>(commitRes);
}

async function uploadDraftSpaceAssetLegacy(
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

export async function uploadDraftSpaceAsset(
  serverUrl: string,
  spaceId: string,
  ticket: string,
  asset: { name: string; bytes: Uint8Array; contentType?: string },
  opts: UploadAssetOpts = {},
): Promise<DraftSpaceAsset> {
  const mode = opts.resumable ?? "auto";
  const threshold = opts.chunkThresholdBytes ?? DEFAULT_RESUMABLE_THRESHOLD_BYTES;
  const shouldResumable = mode === true || (mode === "auto" && asset.bytes.byteLength >= threshold);
  if (shouldResumable) {
    try {
      return await uploadDraftSpaceAssetResumable(serverUrl, spaceId, ticket, asset, opts);
    } catch (err) {
      if (mode === "auto" && err instanceof ServerHttpError && (err.status === 404 || err.status === 405)) {
        return uploadDraftSpaceAssetLegacy(serverUrl, spaceId, ticket, asset, opts);
      }
      throw err;
    }
  }
  return uploadDraftSpaceAssetLegacy(serverUrl, spaceId, ticket, asset, opts);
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

export interface MySpaceEntry {
  readonly id: string;
  readonly kind: "planroom" | "draft_space";
  readonly label: string;
  readonly role: string;
}

export interface MySpacesResponse {
  readonly identity: string;
  readonly planrooms: readonly { readonly id: string; readonly name: string; readonly role: string }[];
  readonly draftSpaces: readonly { readonly id: string; readonly name: string; readonly role: string }[];
  readonly spaces: readonly MySpaceEntry[];
}

/**
 * Fetch spaces accessible to the signed-in user via `GET /me/spaces` (Server v0.2.14–v0.2.15+).
 * Falls back cleanly to synthesizing `spaces` from `planrooms`/`draftSpaces` on older v0.2.14 servers.
 */
export async function fetchMySpaces(
  serverUrl: string,
  token: string,
  opts: ClientCallOpts = {},
): Promise<MySpacesResponse> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/me/spaces`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await readJsonResponse<Record<string, unknown>>(res);
  const identity = typeof data.identity === "string" ? data.identity : "";
  const mapLegacy = (raw: unknown): { id: string; name: string; role: string }[] => {
    if (!Array.isArray(raw)) return [];
    const out: { id: string; name: string; role: string }[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== "string") continue;
      out.push({
        id: o.id,
        name: typeof o.name === "string" ? o.name : o.id,
        role: typeof o.role === "string" ? o.role : "view",
      });
    }
    return out;
  };
  const planrooms = mapLegacy(data.planrooms);
  const draftSpaces = mapLegacy(data.draftSpaces);
  let spaces: MySpaceEntry[] = [];
  if (Array.isArray(data.spaces)) {
    for (const item of data.spaces) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== "string") continue;
      const kind = o.kind === "planroom" ? "planroom" : o.kind === "draft_space" ? "draft_space" : null;
      if (!kind) continue;
      spaces.push({
        id: o.id,
        kind,
        label: typeof o.label === "string" ? o.label : o.id,
        role: typeof o.role === "string" ? o.role : "view",
      });
    }
  } else {
    spaces = [
      ...planrooms.map((p) => ({ id: p.id, kind: "planroom" as const, label: p.name, role: p.role })),
      ...draftSpaces.map((d) => ({ id: d.id, kind: "draft_space" as const, label: d.name, role: d.role })),
    ];
  }
  return { identity, planrooms, draftSpaces, spaces };
}
