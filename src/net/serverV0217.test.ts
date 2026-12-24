import { describe, expect, it } from "vitest";
import {
  fetchServerInfo,
  isServiceDisabledError,
  isServiceEnabled,
  readJsonResponse,
  ServerHttpError,
} from "./serverAuth";
import { fetchMySpaces } from "./draftSpacesClient";

describe("Amalgative Server v0.2.14–v0.2.17 compatibility", () => {
  it("parses live services snapshot from GET /info and defaults older servers to enabled", async () => {
    const info = await fetchServerInfo("https://srv.local", async () =>
      new Response(
        JSON.stringify({
          version: "0.2.17",
          services: {
            redline: true,
            draft: false,
            sequence: true,
            mailDav: false,
            mailShares: true,
            mailAutoReply: false,
            mcp: true,
            pkiRelay: false,
          },
        }),
        { status: 200 },
      ),
    );
    expect(info?.version).toBe("0.2.17");
    expect(isServiceEnabled(info, "draft")).toBe(false);
    expect(isServiceEnabled(info, "mailDav")).toBe(false);
    expect(isServiceEnabled(info, "redline")).toBe(true);
    expect(isServiceEnabled({ version: "0.2.13" }, "draft")).toBe(true);
  });

  it("recognizes HTTP 503 service-disabled rejections from readJsonResponse", async () => {
    let caught: unknown;
    try {
      await readJsonResponse(
        new Response(JSON.stringify({ error: "service disabled", service: "draft" }), {
          status: 503,
        }),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ServerHttpError);
    expect(isServiceDisabledError(caught)).toBe(true);
    expect((caught as ServerHttpError).service).toBe("draft");
    expect(isServiceDisabledError(new ServerHttpError(413, "quota exceeded"))).toBe(false);
  });

  it("fetches GET /me/spaces and synthesizes flat spaces list when absent", async () => {
    const v215 = await fetchMySpaces("https://srv.local", "tok", {
      fetchFn: async (url, init) => {
        expect(url).toBe("https://srv.local/me/spaces");
        expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer tok");
        return new Response(
          JSON.stringify({
            identity: "alice@example.com",
            planrooms: [{ id: "pr-1", name: "Permit Set", role: "owner" }],
            draftSpaces: [{ id: "ds-1", name: "Canal BIM", role: "edit" }],
            spaces: [
              { id: "pr-1", kind: "planroom", label: "Permit Set", role: "owner" },
              { id: "ds-1", kind: "draft_space", label: "Canal BIM", role: "edit" },
            ],
          }),
          { status: 200 },
        );
      },
    });
    expect(v215.spaces).toHaveLength(2);
    expect(v215.draftSpaces[0]?.name).toBe("Canal BIM");

    const v214 = await fetchMySpaces("https://srv.local", "tok", {
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            identity: "bob@example.com",
            planrooms: [{ id: "pr-2", name: "Site", role: "view" }],
            draftSpaces: [{ id: "ds-2", name: "Annex", role: "owner" }],
          }),
          { status: 200 },
        ),
    });
    expect(v214.spaces).toEqual([
      { id: "pr-2", kind: "planroom", label: "Site", role: "view" },
      { id: "ds-2", kind: "draft_space", label: "Annex", role: "owner" },
    ]);
  });
});
