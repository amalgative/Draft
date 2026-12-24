import { readJsonResponse, wsToHttpBase, type FetchLike } from "./serverAuth";

/**
 * HTTP & SSE client for Amalgative Cloud client-facing routes:
 * - `GET /cloud/me`
 * - `GET /cloud/projects`
 * - `GET /cloud/projects/:id/links`
 * - `GET /cloud/notifications`
 * - `POST /cloud/notifications/:id/read`
 * - `GET /cloud/notifications/stream` (fetch-based SSE with Bearer auth)
 *
 * Intentionally i18n-free (`src/net/` reports facts/errors; callers translate).
 */

export type CloudProjectResourceKind = "planroom" | "draft_space" | "sequence_room" | "huddle";

export interface CloudOrgSummary {
  readonly orgId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly planTier: string;
  readonly subscriptionStatus: string;
}

export type CloudActor =
  | { readonly kind: "admin" }
  | { readonly kind: "user"; readonly identity: string; readonly role?: string };

export interface CloudProjectLink {
  readonly projectId: string;
  readonly kind: CloudProjectResourceKind;
  readonly resourceId: string;
  readonly label: string;
  readonly linkedAt: number;
  readonly openUrl?: string;
  readonly webOpenUrl?: string;
}

export interface CloudProject {
  readonly id: string;
  readonly orgId: string;
  readonly name: string;
  readonly createdAt: number;
}

export interface CloudProjectWithLinks extends CloudProject {
  readonly links: readonly CloudProjectLink[];
}

export interface CloudMeResponse {
  readonly org: CloudOrgSummary;
  readonly actor: CloudActor;
  readonly projects: readonly CloudProjectWithLinks[];
}

export interface CloudMentionNotification {
  readonly id: string;
  readonly projectId: string;
  readonly recipient: string;
  readonly actor: string;
  readonly resourceKind: CloudProjectResourceKind;
  readonly resourceId: string;
  readonly excerpt: string;
  readonly at: number;
  readonly readAt: number | null;
}

export interface CloudSseEvent {
  readonly event: string;
  readonly data: string;
}

export interface CloudNotificationStreamHandlers {
  readonly onConnected?: (info: { recipient: string; orgId: string }) => void;
  readonly onMention: (note: CloudMentionNotification) => void;
  readonly onError?: (err: unknown) => void;
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token.trim()}` };
}

export async function fetchCloudMe(
  serverUrl: string,
  token: string,
  fetchFn: FetchLike = fetch,
): Promise<CloudMeResponse> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/cloud/me`, {
    method: "GET",
    headers: bearer(token),
  });
  return readJsonResponse<CloudMeResponse>(res);
}

export async function fetchCloudProjects(
  serverUrl: string,
  token: string,
  fetchFn: FetchLike = fetch,
): Promise<readonly CloudProject[]> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/cloud/projects`, {
    method: "GET",
    headers: bearer(token),
  });
  const data = await readJsonResponse<{ projects?: CloudProject[] }>(res);
  return data.projects ?? [];
}

export async function fetchCloudProjectLinks(
  serverUrl: string,
  token: string,
  projectId: string,
  fetchFn: FetchLike = fetch,
): Promise<readonly CloudProjectLink[]> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(
    `${base}/cloud/projects/${encodeURIComponent(projectId)}/links`,
    {
      method: "GET",
      headers: bearer(token),
    },
  );
  const data = await readJsonResponse<{ links?: CloudProjectLink[] }>(res);
  return data.links ?? [];
}

export async function fetchCloudNotifications(
  serverUrl: string,
  token: string,
  opts: { readonly unreadOnly?: boolean; readonly fetchFn?: FetchLike } = {},
): Promise<readonly CloudMentionNotification[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  const qs = opts.unreadOnly ? "?unread=1" : "";
  const res = await fetchFn(`${base}/cloud/notifications${qs}`, {
    method: "GET",
    headers: bearer(token),
  });
  const data = await readJsonResponse<{ notifications?: CloudMentionNotification[] }>(res);
  return data.notifications ?? [];
}

export async function markCloudNotificationRead(
  serverUrl: string,
  token: string,
  notificationId: string,
  fetchFn: FetchLike = fetch,
): Promise<boolean> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(
    `${base}/cloud/notifications/${encodeURIComponent(notificationId)}/read`,
    {
      method: "POST",
      headers: bearer(token),
    },
  );
  const data = await readJsonResponse<{ ok?: boolean }>(res);
  return data.ok !== false;
}

export async function createCloudProject(
  serverUrl: string,
  token: string,
  name: string,
  fetchFn: FetchLike = fetch,
): Promise<CloudProject> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/cloud/projects`, {
    method: "POST",
    headers: {
      ...bearer(token),
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: name.trim() }),
  });
  const data = await readJsonResponse<{ project?: CloudProject } & Partial<CloudProject>>(res);
  if (data.project) return data.project;
  return {
    id: data.id ?? "",
    orgId: data.orgId ?? "",
    name: data.name ?? name.trim(),
    createdAt: data.createdAt ?? Date.now(),
  };
}

export async function linkCloudProjectResource(
  serverUrl: string,
  token: string,
  projectId: string,
  req: {
    readonly kind: CloudProjectResourceKind;
    readonly resourceId: string;
    readonly label?: string;
  },
  fetchFn: FetchLike = fetch,
): Promise<CloudProjectLink> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(
    `${base}/cloud/projects/${encodeURIComponent(projectId)}/links`,
    {
      method: "POST",
      headers: {
        ...bearer(token),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: req.kind,
        resourceId: req.resourceId,
        ...(req.label ? { label: req.label } : {}),
      }),
    },
  );
  const data = await readJsonResponse<{ link?: CloudProjectLink } & Partial<CloudProjectLink>>(res);
  if (data.link) return data.link;
  return {
    projectId: data.projectId ?? projectId,
    kind: data.kind ?? req.kind,
    resourceId: data.resourceId ?? req.resourceId,
    label: data.label ?? req.label ?? req.resourceId,
    linkedAt: data.linkedAt ?? Date.now(),
    ...(data.openUrl ? { openUrl: data.openUrl } : {}),
    ...(data.webOpenUrl ? { webOpenUrl: data.webOpenUrl } : {}),
  };
}

export async function createCloudBillingPortal(
  serverUrl: string,
  token: string,
  returnUrl?: string,
  fetchFn: FetchLike = fetch,
): Promise<{ readonly url: string }> {
  const base = wsToHttpBase(serverUrl);
  const res = await fetchFn(`${base}/cloud/billing/portal`, {
    method: "POST",
    headers: {
      ...bearer(token),
      "content-type": "application/json",
    },
    body: JSON.stringify(returnUrl ? { returnUrl } : {}),
  });
  const data = await readJsonResponse<{ url?: string }>(res);
  return { url: data.url ?? "" };
}

/**
 * Incrementally parse Server-Sent Events blocks separated by `\n\n` (CRLF normalized).
 * Comment lines starting with `:` (such as keepalives) are skipped.
 * Returns the trailing incomplete buffer to carry into the next chunk.
 */
export function parseSseChunk(
  buffer: string,
  onEvent: (evt: CloudSseEvent) => void,
): string {
  const normalized = buffer.replace(/\r\n/g, "\n");
  let remainder = normalized;
  while (true) {
    const boundary = remainder.indexOf("\n\n");
    if (boundary < 0) break;
    const block = remainder.slice(0, boundary);
    remainder = remainder.slice(boundary + 2);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim() || "message";
      } else if (line.startsWith("data:")) {
        const val = line.slice(5);
        dataLines.push(val.startsWith(" ") ? val.slice(1) : val);
      }
    }
    if (dataLines.length > 0) {
      onEvent({ event: eventName, data: dataLines.join("\n") });
    }
  }
  return remainder;
}

/**
 * Open an abortable fetch-based SSE stream against `GET /cloud/notifications/stream`.
 * Uses `fetch` rather than `EventSource` so `Authorization: Bearer <token>` headers work
 * cleanly across CORS origins.
 */
export async function streamCloudNotifications(
  serverUrl: string,
  token: string,
  handlers: CloudNotificationStreamHandlers,
  opts: { readonly signal?: AbortSignal; readonly fetchFn?: FetchLike } = {},
): Promise<void> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = wsToHttpBase(serverUrl);
  let res: Response;
  try {
    res = await fetchFn(`${base}/cloud/notifications/stream`, {
      method: "GET",
      headers: {
        ...bearer(token),
        accept: "text/event-stream",
      },
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch (err) {
    if (opts.signal?.aborted) return;
    handlers.onError?.(err);
    throw err;
  }

  if (!res.ok) {
    try {
      await readJsonResponse(res);
    } catch (err) {
      handlers.onError?.(err);
      throw err;
    }
  }

  const body = res.body;
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatch = (evt: CloudSseEvent) => {
    try {
      const parsed = JSON.parse(evt.data) as unknown;
      if (!parsed || typeof parsed !== "object") return;
      if (evt.event === "connected") {
        const info = parsed as { recipient?: unknown; orgId?: unknown };
        handlers.onConnected?.({
          recipient: typeof info.recipient === "string" ? info.recipient : "",
          orgId: typeof info.orgId === "string" ? info.orgId : "",
        });
      } else if (evt.event === "mention") {
        handlers.onMention(parsed as CloudMentionNotification);
      }
    } catch {
      // Ignore malformed SSE payloads cleanly so the stream keeps running.
    }
  };

  try {
    while (true) {
      if (opts.signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunk(buffer, dispatch);
      }
    }
    const tail = decoder.decode();
    if (tail) {
      buffer += tail;
      parseSseChunk(buffer + "\n\n", dispatch);
    }
  } catch (err) {
    if (!opts.signal?.aborted) {
      handlers.onError?.(err);
      throw err;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be canceled or released.
    }
  }
}
