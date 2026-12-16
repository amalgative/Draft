import { afterEach, describe, expect, it, vi } from "vitest";
import { draftHost } from "../../licensing/draftHost";
import { clearStoredServerSession, getStoredServerSession, setStoredServerSession } from "../../net/serverAuth";
import type { CommandContext, StringRequest, StringResult } from "../types";
import { serverAuthCommand } from "./serverAuthCommand";

function makeCtx(answers: StringResult[]): {
  ctx: CommandContext;
  echoes: string[];
} {
  const queue = [...answers];
  const echoes: string[] = [];
  const ctx = {
    getString: async (_req: StringRequest): Promise<StringResult> => {
      return queue.shift() ?? { kind: "cancelled" };
    },
    echo: (text: string) => {
      echoes.push(text);
    },
  } as unknown as CommandContext;
  return { ctx, echoes };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  clearStoredServerSession("https://collab.example.com");
});

describe("serverAuthCommand", () => {
  it("completes Email OTP sign-in and stores the ams_ session token", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://collab.example.com/auth/config") {
        return jsonResponse({
          mode: "optional",
          emailEnabled: true,
          oidcEnabled: true,
          allowedDomains: [],
          sessionTtlHours: 720,
          legacyJoinAllowed: true,
        });
      }
      if (url === "https://collab.example.com/auth/email/start") {
        return jsonResponse({
          ok: true,
          challengeId: "chal-1",
          expiresInSec: 600,
          expiresAt: Date.now() + 600_000,
        });
      }
      if (url === "https://collab.example.com/auth/email/verify") {
        return jsonResponse({
          ok: true,
          token: "ams_email_tok",
          session: { id: "u1", identity: "drafter@example.com", provider: "email" },
        });
      }
      return jsonResponse({ error: "unexpected" }, 404);
    });

    const { ctx, echoes } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "SignIn" },
      { kind: "keyword", keyword: "Email" },
      { kind: "string", value: "drafter@example.com" },
      { kind: "string", value: "654321" },
    ]);

    await serverAuthCommand.run(ctx);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getStoredServerSession("https://collab.example.com")).toMatchObject({
      token: "ams_email_tok",
      identity: "drafter@example.com",
      provider: "email",
    });
    expect(echoes.some((line) => line.includes("drafter@example.com"))).toBe(true);
  });

  it("opens external browser for OIDC SSO and extracts token from #token= redirect", async () => {
    const openSpy = vi.spyOn(draftHost, "openExternal").mockResolvedValue(undefined);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://collab.example.com/auth/config") {
        return jsonResponse({
          mode: "required",
          emailEnabled: false,
          oidcEnabled: true,
          allowedDomains: [],
          sessionTtlHours: 720,
          legacyJoinAllowed: false,
        });
      }
      if (url === "https://collab.example.com/auth/oidc/start?format=json") {
        return jsonResponse({ authorizeUrl: "https://idp.example.com/auth?state=1", state: "1" });
      }
      if (url === "https://collab.example.com/auth/session") {
        return jsonResponse({
          ok: true,
          session: {
            id: "u2",
            identity: "sso@example.com",
            provider: "oidc",
            expiresAt: 9999999999999,
          },
        });
      }
      return jsonResponse({ error: "unexpected" }, 404);
    });

    const { ctx } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "SignIn" },
      { kind: "string", value: "https://collab.example.com/#token=ams_oidc_tok" },
    ]);

    await serverAuthCommand.run(ctx);

    expect(openSpy).toHaveBeenCalledWith("https://idp.example.com/auth?state=1");
    expect(getStoredServerSession("https://collab.example.com")).toMatchObject({
      token: "ams_oidc_tok",
      identity: "sso@example.com",
      provider: "oidc",
    });
  });

  it("supports Browser /login handoff, Sessions listing, and SignOutOthers", async () => {
    const openSpy = vi.spyOn(draftHost, "openExternal").mockResolvedValue(undefined);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://collab.example.com/auth/session") {
        return jsonResponse({
          ok: true,
          session: {
            id: "ses-browser",
            identity: "handoff@example.com",
            provider: "email",
            expiresAt: 9999999999999,
          },
        });
      }
      if (url === "https://collab.example.com/auth/sessions") {
        return jsonResponse({
          ok: true,
          sessions: [
            { id: "ses-browser", identity: "handoff@example.com", provider: "email", current: true },
            { id: "ses-other", identity: "handoff@example.com", provider: "oidc", current: false },
          ],
        });
      }
      if (url === "https://collab.example.com/auth/logout-others") {
        return jsonResponse({ ok: true, revoked: 1 });
      }
      return jsonResponse({ error: "unexpected" }, 404);
    });

    const { ctx: browserCtx } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "Browser" },
      { kind: "string", value: "amalgative-draft://auth#token=ams_browser_tok" },
    ]);
    await serverAuthCommand.run(browserCtx);
    expect(openSpy).toHaveBeenCalledWith(
      "https://collab.example.com/login?app_redirect=amalgative-draft%3A%2F%2Fauth",
    );
    expect(getStoredServerSession("https://collab.example.com")?.token).toBe("ams_browser_tok");

    const { ctx: listCtx, echoes: listEchoes } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "Sessions" },
    ]);
    await serverAuthCommand.run(listCtx);
    expect(listEchoes).toHaveLength(2);
    expect(listEchoes[0]).toContain("ses-browser");
    expect(listEchoes[1]).toContain("ses-other");

    setStoredServerSession("https://collab.example.com", {
      baseUrl: "https://collab.example.com",
      token: "ams_browser_tok",
      identity: "handoff@example.com",
      provider: "email",
    });
    const { ctx: outOthersCtx, echoes: outOthersEchoes } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "SignOutOthers" },
    ]);
    await serverAuthCommand.run(outOthersCtx);
    expect(outOthersEchoes[0]).toContain("1");
  });

  it("reports Status and clears local token on SignOut", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://collab.example.com/auth/config") {
        return jsonResponse({
          mode: "off",
          emailEnabled: false,
          oidcEnabled: false,
          allowedDomains: [],
          sessionTtlHours: 720,
          legacyJoinAllowed: true,
        });
      }
      if (url === "https://collab.example.com/auth/logout") {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ error: "unexpected" }, 404);
    });

    const { ctx: statusCtx, echoes: statusEchoes } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "Status" },
    ]);
    await serverAuthCommand.run(statusCtx);
    expect(statusEchoes.some((e) => e.includes("off"))).toBe(true);

    const { ctx: outCtx, echoes: outEchoes } = makeCtx([
      { kind: "string", value: "https://collab.example.com" },
      { kind: "keyword", keyword: "SignOut" },
    ]);
    await serverAuthCommand.run(outCtx);
    expect(outEchoes.length).toBe(1);
    expect(getStoredServerSession("https://collab.example.com")).toBeNull();
  });
});
