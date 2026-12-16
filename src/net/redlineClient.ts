import { t } from "../i18n/t";
import { wsToHttpBase } from "./serverAuth";

/**
 * HTTP client for Amalgative Redline (`/planrooms*` and `/huddles*`) endpoints
 * hosted by Amalgative Server, plus `amalgative-redline://` / web handoff links.
 */

export interface PlanroomFileSummary {
  readonly fileId: string;
  readonly folder: string;
  readonly name: string;
  readonly currentVersion: number;
  readonly checkout?: {
    readonly by?: string;
    readonly mode?: string;
    readonly note?: string;
  } | null;
}

export interface PlanroomJoinResult {
  readonly planroomId: string;
  readonly ticket: string;
  readonly role: string;
  readonly title: string;
  readonly state: string;
}

export interface PlanroomSnapshot {
  readonly planroomId: string;
  readonly title?: string;
  readonly folders: readonly string[];
  readonly files: readonly PlanroomFileSummary[];
}

export interface PlanroomPublishResult {
  readonly fileId: string;
  readonly folder: string;
  readonly name: string;
  readonly version: number;
  readonly unchanged: boolean;
  readonly action: "upload" | "checkin";
}

export interface PlanroomShareResult {
  readonly token: string;
  readonly shareUrl: string;
}

export interface HuddleJoinResult {
  readonly huddleId: string;
  readonly code?: string;
  readonly ticket: string;
  readonly title?: string;
}

export interface HuddleUploadResult {
  readonly docId: string;
  readonly name: string;
  readonly pdfHash?: string;
  readonly bytes?: number;
}

export interface RedlinePdfDownload {
  readonly bytes: Uint8Array;
  readonly etag?: string;
}

export class RedlineClientError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    if (code) this.code = code;
  }
}

function normalizeServer(serverUrl: string): string {
  const http = wsToHttpBase(serverUrl.trim() || "http://localhost:8080");
  return http.replace(/\/+$/, "");
}

/** Lowercase hex SHA-256 digest of a byte buffer via Web Crypto. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readError(res: Response): Promise<RedlineClientError> {
  let msg = t("publishRedline.refuse.httpStatus", { status: String(res.status) });
  let code: string | undefined;
  try {
    const body = (await res.json()) as { error?: string; message?: string; code?: string };
    if (typeof body.error === "string" && body.error) msg = body.error;
    else if (typeof body.message === "string" && body.message) msg = body.message;
    if (typeof body.code === "string") code = body.code;
  } catch {
    // Non-JSON response body: keep HTTP status message.
  }
  return new RedlineClientError(msg, res.status, code);
}

/** Join an existing Redline Plan Room by share/join code. */
export async function joinPlanroom(
  serverUrl: string,
  params: { code: string; identity: string; password?: string; hostKey?: string },
): Promise<PlanroomJoinResult> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(`${base}/planrooms/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: params.code.trim(),
      identity: params.identity.trim() || "drafter",
      ...(params.password ? { password: params.password } : {}),
      ...(params.hostKey ? { hostKey: params.hostKey } : {}),
    }),
  });
  if (!res.ok) throw await readError(res);
  return (await res.json()) as PlanroomJoinResult;
}

/** Retrieve current folders and files in a joined Plan Room. */
export async function getPlanroom(
  serverUrl: string,
  planroomId: string,
  ticket: string,
): Promise<PlanroomSnapshot> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(`${base}/planrooms/${encodeURIComponent(planroomId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${ticket}` },
  });
  if (!res.ok) throw await readError(res);
  const data = (await res.json()) as Partial<PlanroomSnapshot>;
  return {
    planroomId: data.planroomId ?? planroomId,
    ...(data.title ? { title: data.title } : {}),
    folders: Array.isArray(data.folders) ? data.folders : [],
    files: Array.isArray(data.files) ? data.files : [],
  };
}

/** Normalize a Plan Room folder path (`""` for root, `"Arch/Issued"` otherwise). */
export function normalizePlanroomFolder(folder: string | undefined): string {
  if (!folder) return "";
  return folder
    .replace(/\\/g, "/")
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== ".")
    .join("/");
}

/**
 * Ensure every segment of a nested folder path exists inside a Plan Room.
 * Server `409 Conflict` (already exists) is treated as success.
 */
export async function ensurePlanroomFolder(
  serverUrl: string,
  planroomId: string,
  ticket: string,
  folderPath: string,
): Promise<string> {
  const clean = normalizePlanroomFolder(folderPath);
  if (!clean) return "";
  const base = normalizeServer(serverUrl);
  const parts = clean.split("/");
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    const res = await fetch(`${base}/planrooms/${encodeURIComponent(planroomId)}/folders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ticket}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ path: acc }),
    });
    if (!res.ok && res.status !== 409) throw await readError(res);
  }
  return clean;
}

function pdfBody(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Upload a PDF to a Plan Room folder, or automatically checkout + check in a new
 * version when a file with the same folder and name already exists.
 */
export async function publishPdfToPlanroom(
  serverUrl: string,
  params: {
    planroomId: string;
    ticket: string;
    folder?: string;
    name: string;
    pdfBytes: Uint8Array;
    note?: string;
  },
): Promise<PlanroomPublishResult> {
  const base = normalizeServer(serverUrl);
  const folder = await ensurePlanroomFolder(base, params.planroomId, params.ticket, params.folder ?? "");
  const name = params.name.trim() || "Sheet.pdf";
  const snapshot = await getPlanroom(base, params.planroomId, params.ticket);
  const existing = snapshot.files.find(
    (f) => normalizePlanroomFolder(f.folder) === folder && f.name.toLowerCase() === name.toLowerCase(),
  );
  const hash = await sha256Hex(params.pdfBytes);
  const note = params.note?.trim() || t("publishRedline.note.default");

  if (existing) {
    const co = await fetch(
      `${base}/planrooms/${encodeURIComponent(params.planroomId)}/files/${encodeURIComponent(existing.fileId)}/checkout`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.ticket}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mode: "exclusive", note }),
      },
    );
    if (!co.ok && co.status !== 409) throw await readError(co);

    const qs = new URLSearchParams({ sha256: hash, note });
    const ci = await fetch(
      `${base}/planrooms/${encodeURIComponent(params.planroomId)}/files/${encodeURIComponent(existing.fileId)}/checkin?${qs.toString()}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${params.ticket}`,
          "Content-Type": "application/pdf",
        },
        body: pdfBody(params.pdfBytes),
      },
    );
    if (!ci.ok) throw await readError(ci);
    const out = (await ci.json()) as {
      version?: number;
      unchanged?: boolean;
      file?: { currentVersion?: number };
    };
    return {
      fileId: existing.fileId,
      folder,
      name: existing.name,
      version: out.version ?? out.file?.currentVersion ?? existing.currentVersion + (out.unchanged ? 0 : 1),
      unchanged: out.unchanged === true,
      action: "checkin",
    };
  }

  const qs = new URLSearchParams({
    folder,
    name,
    sha256: hash,
    note,
  });
  const up = await fetch(
    `${base}/planrooms/${encodeURIComponent(params.planroomId)}/files?${qs.toString()}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${params.ticket}`,
        "Content-Type": "application/pdf",
      },
      body: pdfBody(params.pdfBytes),
    },
  );
  if (!up.ok) throw await readError(up);
  const created = (await up.json()) as { fileId: string; version?: number };
  return {
    fileId: created.fileId,
    folder,
    name,
    version: created.version ?? 1,
    unchanged: false,
    action: "upload",
  };
}

/** Create an external view/share link (`/s/<token>`) for a Plan Room file. */
export async function createPlanroomShare(
  serverUrl: string,
  planroomId: string,
  ticket: string,
  params: { fileId: string; version?: number; expiresAt?: string; noDownload?: boolean },
): Promise<PlanroomShareResult> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(`${base}/planrooms/${encodeURIComponent(planroomId)}/shares`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ticket}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw await readError(res);
  const body = (await res.json()) as { token: string; url?: string };
  const shareUrl = body.url
    ? body.url.startsWith("http")
      ? body.url
      : base + (body.url.startsWith("/") ? "" : "/") + body.url
    : `${base}/s/${encodeURIComponent(body.token)}`;
  return { token: body.token, shareUrl };
}

/** Download raw PDF bytes from a Plan Room file (following 302/307 redirects). */
export async function fetchPlanroomFilePdf(
  serverUrl: string,
  planroomId: string,
  ticket: string,
  fileId: string,
  version?: number,
): Promise<RedlinePdfDownload> {
  const base = normalizeServer(serverUrl);
  const vq = typeof version === "number" ? `?version=${version}` : "";
  const res = await fetch(
    `${base}/planrooms/${encodeURIComponent(planroomId)}/files/${encodeURIComponent(fileId)}/pdf${vq}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${ticket}` },
      redirect: "follow",
    },
  );
  if (!res.ok) throw await readError(res);
  const etag = res.headers.get("etag") ?? undefined;
  return { bytes: new Uint8Array(await res.arrayBuffer()), ...(etag ? { etag } : {}) };
}

/** Fetch a frozen Huddle markup set snapshot stored inside a Plan Room. */
export async function fetchPlanroomMarkupSet(
  serverUrl: string,
  planroomId: string,
  ticket: string,
  setId: string,
): Promise<unknown> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(
    `${base}/planrooms/${encodeURIComponent(planroomId)}/markup-sets/${encodeURIComponent(setId)}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${ticket}` },
    },
  );
  if (!res.ok) throw await readError(res);
  return await res.json();
}

/** Create a new Redline Huddle room. */
export async function createHuddle(
  serverUrl: string,
  params: { title: string; identity: string; password?: string },
): Promise<HuddleJoinResult> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(`${base}/huddles`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw await readError(res);
  return (await res.json()) as HuddleJoinResult;
}

/** Join an existing Redline Huddle by code. */
export async function joinHuddle(
  serverUrl: string,
  params: { code: string; identity: string; password?: string; hostKey?: string },
): Promise<HuddleJoinResult> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(`${base}/huddles/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: params.code.trim(),
      identity: params.identity.trim() || "drafter",
      ...(params.password ? { password: params.password } : {}),
      ...(params.hostKey ? { hostKey: params.hostKey } : {}),
    }),
  });
  if (!res.ok) throw await readError(res);
  return (await res.json()) as HuddleJoinResult;
}

/** Sanitize a document identifier for `PUT /huddles/:id/documents/:docId` (`[A-Za-z0-9_-]{1,64}`). */
export function sanitizeHuddleDocId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return cleaned || "draft-sheet";
}

/** Upload a PDF document into an active Huddle. */
export async function uploadPdfToHuddle(
  serverUrl: string,
  params: {
    huddleId: string;
    ticket: string;
    docId: string;
    name: string;
    pdfBytes: Uint8Array;
    pages?: number;
  },
): Promise<HuddleUploadResult> {
  const base = normalizeServer(serverUrl);
  const docId = sanitizeHuddleDocId(params.docId);
  const qs = new URLSearchParams({ name: params.name.trim() || `${docId}.pdf` });
  if (typeof params.pages === "number" && params.pages > 0) {
    qs.set("pages", String(Math.round(params.pages)));
  }
  const res = await fetch(
    `${base}/huddles/${encodeURIComponent(params.huddleId)}/documents/${encodeURIComponent(docId)}?${qs.toString()}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${params.ticket}`,
        "Content-Type": "application/pdf",
      },
      body: pdfBody(params.pdfBytes),
    },
  );
  if (!res.ok) throw await readError(res);
  return (await res.json()) as HuddleUploadResult;
}

/** Download a Huddle document PDF (following 302/307 redirects). */
export async function fetchHuddleDocumentPdf(
  serverUrl: string,
  huddleId: string,
  ticket: string,
  docId: string,
): Promise<RedlinePdfDownload> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(
    `${base}/huddles/${encodeURIComponent(huddleId)}/documents/${encodeURIComponent(docId)}/pdf`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${ticket}` },
      redirect: "follow",
    },
  );
  if (!res.ok) throw await readError(res);
  const etag = res.headers.get("etag") ?? undefined;
  return { bytes: new Uint8Array(await res.arrayBuffer()), ...(etag ? { etag } : {}) };
}

/** Build desktop (`amalgative-redline://`) and web handoff URLs for a Plan Room or Huddle. */
export function buildRedlineHandoffUrls(
  serverUrl: string,
  target: { kind: "planroom" | "huddle"; code: string; fileId?: string },
): { desktopUrl: string; webUrl: string } {
  const base = normalizeServer(serverUrl);
  const qs = new URLSearchParams({
    server: base,
    code: target.code.trim(),
    ...(target.fileId ? { fileId: target.fileId } : {}),
  });
  const pathKind = target.kind === "planroom" ? "planroom" : "huddle";
  return {
    desktopUrl: `amalgative-redline://${pathKind}?${qs.toString()}`,
    webUrl: `${base}/${pathKind}?${qs.toString()}`,
  };
}
