import { describe, expect, it } from "vitest";
import {
  ServerHttpError,
  buildBrowserLoginUrl,
  clearStoredServerSession,
  extractTokenFromRedirect,
  fetchServerInfo,
  getServerAuthConfig,
  getServerAuthSession,
  getStoredServerSession,
  httpToWsBase,
  isStorageQuotaError,
  listServerAuthSessions,
  logoutOtherServerSessions,
  logoutServerAuth,
  parseConnectUri,
  parseOpenResourceUri,
  setStoredServerSession,
  startEmailAuth,
  startOidcAuth,
  verifyEmailAuth,
  wsToHttpBase,
  type FetchLike,
} from "./serverAuth";

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("serverAuth HTTP client", () => {
  it("normalizes ws/wss/http/https URLs cleanly", () => {
    expect(wsToHttpBase("ws://collab.local:8080/")).toBe("http://collab.local:8080");
    expect(wsToHttpBase("wss://collab.firm.example")).toBe("https://collab.firm.example");
    expect(httpToWsBase("https://collab.firm.example/")).toBe("wss://collab.firm.example");
    expect(httpToWsBase("http://localhost:8080")).toBe("ws://localhost:8080");
    expect(buildBrowserLoginUrl("wss://collab.firm.example/", "amalgative-draft://auth")).toBe(
      "https://collab.firm.example/login?app_redirect=amalgative-draft%3A%2F%2Fauth",
    );
    expect(extractTokenFromRedirect("amalgative-draft://auth#token=ams_abc123")).toBe("ams_abc123");
  });

  it("queries GET /auth/config, completes Email OTP, starts OIDC, and inspects/revokes sessions", async () => {
    const calls: { url: string; method?: string; auth?: string }[] = [];
    const fetchMock: FetchLike = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method, auth: headers.get("authorization") ?? undefined });
      if (url.endsWith("/auth/config")) {
        return jsonRes(200, {
          mode: "optional",
          emailEnabled: true,
          oidcEnabled: true,
          oidcIssuer: "https://accounts.google.com",
          allowedDomains: ["firm.example"],
          sessionTtlHours: 168,
          legacyJoinAllowed: true,
        });
      }
      if (url.endsWith("/auth/email/start")) {
        return jsonRes(200, {
          ok: true,
          challengeId: "chg-1",
          expiresInSec: 600,
          expiresAt: Date.now() + 600_000,
        });
      }
      if (url.endsWith("/auth/email/verify")) {
        return jsonRes(200, {
          ok: true,
          token: "ams_test_token",
          session: { identity: "ada@firm.example", provider: "email", expiresAt: Date.now() + 3600_000 },
        });
      }
      if (url.includes("/auth/oidc/start")) {
        return jsonRes(200, { authorizeUrl: "https://idp.example/auth?s=1", state: "st-1" });
      }
      if (url.endsWith("/auth/session")) {
        return jsonRes(200, {
          ok: true,
          session: { identity: "ada@firm.example", provider: "oidc", expiresAt: Date.now() + 3600_000 },
        });
      }
      if (url.endsWith("/auth/sessions")) {
        return jsonRes(200, {
          ok: true,
          sessions: [
            { id: "ses-1", identity: "ada@firm.example", provider: "oidc", current: true },
            { id: "ses-2", identity: "ada@firm.example", provider: "email", current: false },
          ],
        });
      }
      if (url.endsWith("/auth/logout-others")) {
        return jsonRes(200, { ok: true, revoked: 1 });
      }
      if (url.endsWith("/auth/logout")) {
        return jsonRes(200, { ok: true });
      }
      return jsonRes(404, { error: "not found" });
    };

    const cfg = await getServerAuthConfig("ws://localhost:8080", fetchMock);
    expect(cfg.mode).toBe("optional");
    expect(cfg.emailEnabled).toBe(true);
    expect(cfg.oidcEnabled).toBe(true);

    const started = await startEmailAuth("http://localhost:8080", "ada@firm.example", fetchMock);
    expect(started.challengeId).toBe("chg-1");
    expect(started.expiresInSec).toBe(600);
    expect(started.expiresAt).toBeGreaterThan(Date.now());

    const verified = await verifyEmailAuth(
      "http://localhost:8080",
      { challengeId: "chg-1", email: "ada@firm.example", code: "123456" },
      fetchMock,
    );
    expect(verified.token).toBe("ams_test_token");
    expect(verified.session.identity).toBe("ada@firm.example");

    const oidc = await startOidcAuth("http://localhost:8080", undefined, fetchMock);
    expect(oidc.authorizeUrl).toContain("https://idp.example/auth");

    const sess = await getServerAuthSession("http://localhost:8080", "ams_test_token", fetchMock);
    expect(sess.identity).toBe("ada@firm.example");

    const sessions = await listServerAuthSessions("http://localhost:8080", "ams_test_token", fetchMock);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.current).toBe(true);

    const outOthers = await logoutOtherServerSessions("http://localhost:8080", "ams_test_token", fetchMock);
    expect(outOthers).toEqual({ ok: true, revoked: 1 });

    await logoutServerAuth("http://localhost:8080", "ams_test_token", fetchMock);
    expect(calls.find((c) => c.url.endsWith("/auth/logout"))?.auth).toBe("Bearer ams_test_token");
  });

  it("throws ServerHttpError on non-2xx replies and stores/clears per-server sessions", async () => {
    const errFetch: FetchLike = async () => jsonRes(401, { reason: "invalid_code" });
    await expect(
      verifyEmailAuth("http://localhost:8080", { challengeId: "x", email: "a@b.c", code: "000000" }, errFetch),
    ).rejects.toBeInstanceOf(ServerHttpError);

    clearStoredServerSession("ws://localhost:8080");
    expect(getStoredServerSession("http://localhost:8080")).toBeNull();
    setStoredServerSession("ws://localhost:8080", {
      baseUrl: "http://localhost:8080",
      token: "ams_saved",
      identity: "ada@firm.example",
      provider: "email",
      expiresAt: Date.now() + 60_000,
    });
    expect(getStoredServerSession("http://localhost:8080")?.token).toBe("ams_saved");
    clearStoredServerSession("ws://localhost:8080");
    expect(getStoredServerSession("http://localhost:8080")).toBeNull();
  });

  it("parses GET /info with optional additive capabilities.cloud cleanly", async () => {
    const cloudInfo = await fetchServerInfo("ws://cloud.example", async () =>
      jsonRes(200, {
        version: "0.2.5",
        product: "amalgative-server",
        capabilities: {
          cloud: {
            enabled: true,
            provider: "Amalgative Cloud",
            oidcRoleMapping: true,
            largeBlobOffload: true,
            projectHub: true,
          },
        },
      }),
    );
    expect(cloudInfo).toEqual({
      version: "0.2.5",
      product: "amalgative-server",
      cloud: {
        enabled: true,
        provider: "Amalgative Cloud",
        oidcRoleMapping: true,
        largeBlobOffload: true,
        projectHub: true,
      },
    });

    const ossInfo = await fetchServerInfo("http://oss.example", async () =>
      jsonRes(200, { version: "0.2.5" }),
    );
    expect(ossInfo).toEqual({ version: "0.2.5" });

    const offline = await fetchServerInfo("http://down.example", async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(offline).toBeNull();
  });

  it("parses v0.2.12 connectUri and resumableUploads metadata, pairing URIs, and 413 quota errors", async () => {
    const info = await fetchServerInfo("http://lan.example:8080", async () =>
      jsonRes(200, {
        version: "0.2.12",
        connectUri: "amalgative://connect?url=http%3A%2F%2Flan.example%3A8080&pki=%2Fpki",
        resumableUploads: { enabled: true, endpoint: "/uploads", maxChunkBytes: 8_388_608 },
      }),
    );
    expect(info).toEqual({
      version: "0.2.12",
      connectUri: "amalgative://connect?url=http%3A%2F%2Flan.example%3A8080&pki=%2Fpki",
      resumableUploads: { enabled: true, endpoint: "/uploads", maxChunkBytes: 8_388_608 },
    });

    expect(parseConnectUri("amalgative://connect?url=wss%3A%2F%2Fsync.example.com%2F&pki=%2Fpki")).toEqual({
      serverUrl: "https://sync.example.com",
      pkiPath: "/pki",
    });
    expect(parseConnectUri("amalgative://connect?url=http://10.0.0.5:8080")).toEqual({
      serverUrl: "http://10.0.0.5:8080",
    });
    expect(parseConnectUri("https://sync.example.com")).toBeNull();
    expect(parseConnectUri("amalgative://other?url=http://a.b")).toBeNull();
    expect(parseConnectUri("amalgative://connect")).toBeNull();
    expect(parseConnectUri("amalgative://connect?url=javascript:alert(1)")).toBeNull();

    expect(isStorageQuotaError(new ServerHttpError(413, "storage quota exceeded"))).toBe(true);
    expect(isStorageQuotaError(new ServerHttpError(400, "bad request"))).toBe(false);
    expect(isStorageQuotaError(new Error("boom"))).toBe(false);
  });

  it("parses v0.2.13 deepLinks metadata and cross-app open resource URIs", async () => {
    const info = await fetchServerInfo("http://srv.example:8080", async () =>
      jsonRes(200, {
        version: "0.2.13",
        deepLinks: { enabled: true, openPath: "/open/resource", scheme: "amalgative://open" },
      }),
    );
    expect(info?.deepLinks).toEqual({
      enabled: true,
      openPath: "/open/resource",
      scheme: "amalgative://open",
    });

    expect(
      parseOpenResourceUri(
        "amalgative://open?kind=draft_space&id=sp1&code=JOIN99&label=Canal%20BIM&url=https%3A%2F%2Fcloud.example",
      ),
    ).toEqual({
      kind: "draft_space",
      id: "sp1",
      code: "JOIN99",
      label: "Canal BIM",
      serverUrl: "https://cloud.example",
    });
    expect(parseOpenResourceUri("amalgative-draft://open?kind=planroom&id=pr1")).toEqual({
      kind: "planroom",
      id: "pr1",
    });
    expect(parseOpenResourceUri("amalgative://open?kind=unknown&id=x")).toBeNull();
    expect(parseOpenResourceUri("amalgative://open?kind=draft_space")).toBeNull();
  });
});
