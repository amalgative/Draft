import { describe, expect, it } from "vitest";
import {
  createCloudBillingPortal,
  createCloudProject,
  fetchCloudMe,
  fetchCloudNotifications,
  fetchCloudProjectLinks,
  fetchCloudProjects,
  linkCloudProjectResource,
  markCloudNotificationRead,
  parseSseChunk,
  streamCloudNotifications,
  type CloudMentionNotification,
  type CloudSseEvent,
} from "./cloudClient";
import type { FetchLike } from "./serverAuth";

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("cloudClient", () => {
  it("fetches /cloud/me, /cloud/projects, /cloud/projects/:id/links, notifications, and mark-read", async () => {
    const calls: string[] = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get("authorization");
      expect(auth).toBe("Bearer ams_tok");
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/cloud/me")) {
        return jsonRes(200, {
          org: { orgId: "org_1", slug: "acme", displayName: "Acme Arch", planTier: "team", subscriptionStatus: "active" },
          actor: { kind: "user", identity: "ada@acme.example", role: "editor" },
          projects: [
            {
              id: "prj_1",
              orgId: "org_1",
              name: "Canal Library",
              createdAt: 1,
              links: [{ projectId: "prj_1", kind: "draft_space", resourceId: "sp_1", label: "BIM Model", linkedAt: 2 }],
            },
          ],
        });
      }
      if (url.endsWith("/cloud/projects")) {
        return jsonRes(200, { projects: [{ id: "prj_1", orgId: "org_1", name: "Canal Library", createdAt: 1 }] });
      }
      if (url.endsWith("/cloud/projects/prj_1/links")) {
        return jsonRes(200, {
          links: [{ projectId: "prj_1", kind: "draft_space", resourceId: "sp_1", label: "BIM Model", linkedAt: 2 }],
        });
      }
      if (url.endsWith("/cloud/notifications?unread=1")) {
        return jsonRes(200, {
          notifications: [
            {
              id: "n_1",
              projectId: "prj_1",
              recipient: "ada@acme.example",
              actor: "bob@acme.example",
              resourceKind: "planroom",
              resourceId: "pr_1",
              excerpt: "@ada check sheet A101",
              at: 10,
              readAt: null,
            },
          ],
        });
      }
      if (url.endsWith("/cloud/notifications/n_1/read")) {
        return jsonRes(200, { ok: true });
      }
      return jsonRes(404, { error: "not found" });
    };

    const me = await fetchCloudMe("wss://cloud.example", "ams_tok", mockFetch);
    expect(me.org.displayName).toBe("Acme Arch");
    expect(me.projects[0]?.links[0]?.resourceId).toBe("sp_1");

    const projects = await fetchCloudProjects("https://cloud.example", "ams_tok", mockFetch);
    expect(projects).toHaveLength(1);

    const links = await fetchCloudProjectLinks("https://cloud.example", "ams_tok", "prj_1", mockFetch);
    expect(links[0]?.label).toBe("BIM Model");

    const notes = await fetchCloudNotifications("https://cloud.example", "ams_tok", { unreadOnly: true, fetchFn: mockFetch });
    expect(notes[0]?.excerpt).toContain("@ada");

    expect(await markCloudNotificationRead("https://cloud.example", "ams_tok", "n_1", mockFetch)).toBe(true);
    expect(calls).toHaveLength(5);
  });

  it("parses incremental SSE chunks and skips keepalive comments", () => {
    const events: CloudSseEvent[] = [];
    let buf = parseSseChunk(": keepalive\n\nevent: con", (e) => events.push(e));
    expect(events).toEqual([]);
    buf = parseSseChunk(buf + 'nected\ndata: {"recipient":"ada"}\n\nevent: mention\ndata: {"id":"m1"}\n\n', (e) =>
      events.push(e),
    );
    expect(buf).toBe("");
    expect(events).toEqual([
      { event: "connected", data: '{"recipient":"ada"}' },
      { event: "mention", data: '{"id":"m1"}' },
    ]);
  });

  it("streams live connected and mention SSE events over fetch", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: connected\ndata: {"recipient":"ada@acme.example","orgId":"org_1"}\n\n'));
        controller.enqueue(encoder.encode(": keepalive\n\n"));
        controller.enqueue(
          encoder.encode(
            'event: mention\ndata: {"id":"m9","projectId":"prj_1","recipient":"ada@acme.example","actor":"bob","resourceKind":"draft_space","resourceId":"sp_1","excerpt":"@ada review roof","at":99,"readAt":null}\n\n',
          ),
        );
        controller.close();
      },
    });
    const mockFetch: FetchLike = async (_url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe("Bearer ams_tok");
      expect(headers.get("accept")).toBe("text/event-stream");
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    let connectedRecipient = "";
    const mentions: CloudMentionNotification[] = [];
    await streamCloudNotifications(
      "https://cloud.example",
      "ams_tok",
      {
        onConnected: (info) => {
          connectedRecipient = info.recipient;
        },
        onMention: (note) => mentions.push(note),
      },
      { fetchFn: mockFetch },
    );
    expect(connectedRecipient).toBe("ada@acme.example");
    expect(mentions).toHaveLength(1);
    expect(mentions[0]?.id).toBe("m9");
  });

  it("supports org-owner project creation, resource linking, and billing portal", async () => {
    const calls: { method: string; url: string; body: unknown }[] = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      if (method === "POST" && url.endsWith("/cloud/projects")) {
        return jsonRes(201, { project: { id: "prj_2", orgId: "org_1", name: "River Annex", createdAt: 100 } });
      }
      if (method === "POST" && url.endsWith("/cloud/projects/prj_2/links")) {
        return jsonRes(201, {
          link: { projectId: "prj_2", kind: "draft_space", resourceId: "sp_9", label: "Model", linkedAt: 101 },
        });
      }
      if (method === "POST" && url.endsWith("/cloud/billing/portal")) {
        return jsonRes(200, { url: "https://billing.example/session/abc" });
      }
      return jsonRes(404, { error: "not found" });
    };

    const proj = await createCloudProject("https://cloud.example", "ams_tok", "River Annex", mockFetch);
    expect(proj.id).toBe("prj_2");

    const link = await linkCloudProjectResource(
      "https://cloud.example",
      "ams_tok",
      "prj_2",
      { kind: "draft_space", resourceId: "sp_9", label: "Model" },
      mockFetch,
    );
    expect(link.resourceId).toBe("sp_9");

    const portal = await createCloudBillingPortal("https://cloud.example", "ams_tok", undefined, mockFetch);
    expect(portal.url).toBe("https://billing.example/session/abc");
    expect(calls).toHaveLength(3);
  });
});
