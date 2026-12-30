import { describe, expect, it } from "vitest";
import "../commands/registry";
import {
  askGoogle,
  GOOGLE_MAX_TOKENS,
  GOOGLE_SPEC,
  GOOGLE_URL,
  googleStopIn,
  googleTextIn,
} from "./googleProvider";
import { isBuilt, providerById } from "./providers";
import type { FetchLike } from "./localRunner";

const PLACEHOLDER = "placeholder-not-a-credential";

const PROPOSAL_JSON = JSON.stringify({
  note: "Added circle",
  commands: [{ id: "draw.circle", answers: ["0,0", "5"] }],
});

const ANSWERED = {
  candidates: [{ content: { parts: [{ text: PROPOSAL_JSON }] }, finishReason: "STOP" }],
};

const responding = (body: unknown, status = 200): FetchLike => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe("googleTextIn and googleStopIn", () => {
  it("joins candidate content text parts and returns null when empty", () => {
    expect(googleTextIn(ANSWERED)).toBe(PROPOSAL_JSON);
    expect(googleTextIn({ candidates: [{ content: { parts: [] } }] })).toBeNull();
    expect(googleTextIn({ candidates: [] })).toBeNull();
    expect(googleTextIn(null)).toBeNull();
  });

  it("maps SAFETY/RECITATION/PROHIBITED_CONTENT to declined and MAX_TOKENS to truncated", () => {
    expect(googleStopIn({ candidates: [{ finishReason: "SAFETY" }] })).toBe("declined");
    expect(googleStopIn({ candidates: [{ finishReason: "RECITATION" }] })).toBe("declined");
    expect(googleStopIn({ candidates: [{ finishReason: "PROHIBITED_CONTENT" }] })).toBe("declined");
    expect(googleStopIn({ candidates: [{ finishReason: "MAX_TOKENS" }] })).toBe("truncated");
    expect(googleStopIn({ candidates: [{ finishReason: "STOP" }] })).toBeNull();
  });
});

describe("askGoogle", () => {
  it("sends key only in x-goog-api-key header and never in query string", async () => {
    let url = "";
    let headers: Record<string, string> | undefined;
    let body = "";
    const spy: FetchLike = async (u, init) => {
      url = u;
      headers = init?.headers;
      body = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const res = await askGoogle("sys", "draw circle", PLACEHOLDER, spy);
    expect(url).toBe(GOOGLE_URL);
    expect(url).not.toContain(PLACEHOLDER);
    expect(headers?.["x-goog-api-key"]).toBe(PLACEHOLDER);
    const parsed = JSON.parse(body);
    expect(parsed.generationConfig.maxOutputTokens).toBe(GOOGLE_MAX_TOKENS);
    expect(res).toMatchObject({ ok: true, proposal: { note: "Added circle" } });
  });

  it("maps HTTP errors and stop reasons honestly without leaking credentials", async () => {
    await expect(askGoogle("s", "q", PLACEHOLDER, responding({}, 403))).resolves.toMatchObject({
      ok: false,
      refusal: "bad-key",
    });
    await expect(askGoogle("s", "q", PLACEHOLDER, responding({}, 429))).resolves.toMatchObject({
      ok: false,
      refusal: "rate-limited",
    });
    await expect(askGoogle("s", "q", PLACEHOLDER, responding({}, 500))).resolves.toMatchObject({
      ok: false,
      refusal: "provider-down",
    });
    await expect(
      askGoogle(
        "s",
        "q",
        PLACEHOLDER,
        responding({ candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] }),
      ),
    ).resolves.toMatchObject({ ok: false, refusal: "declined" });
    await expect(
      askGoogle(
        "s",
        "q",
        PLACEHOLDER,
        responding({ candidates: [{ content: { parts: [{ text: "{" }] }, finishReason: "MAX_TOKENS" }] }),
      ),
    ).resolves.toMatchObject({ ok: false, refusal: "truncated" });
  });

  it("returns no-key with zero fetch calls when key is null", async () => {
    let calls = 0;
    const spy: FetchLike = async () => {
      calls++;
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await expect(askGoogle("s", "q", null, spy)).resolves.toMatchObject({
      ok: false,
      refusal: "no-key",
    });
    expect(calls).toBe(0);
    expect(GOOGLE_SPEC.name).toBe("google");
  });

  it("wires the google row in ASSISTANT_PROVIDERS", async () => {
    const row = providerById("google")!;
    expect(isBuilt(row)).toBe(true);
    expect(row.leavesTheMachine).toBe(true);
    expect(row.needsKey).toBe(true);
    let apiKey = "";
    const spy: FetchLike = async (_u, init) => {
      apiKey = init?.headers?.["x-goog-api-key"] ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const r = await row.ask!("draw circle", { runner: null, model: null, key: PLACEHOLDER, fetch: spy });
    expect(apiKey).toBe(PLACEHOLDER);
    expect(r).toMatchObject({ ok: true });
  });

  it("sends multimodal inline_data parts when attachments are provided", async () => {
    let raw = "";
    const spy: FetchLike = async (_u, init) => {
      raw = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const att = [{ id: "1", name: "s.webp", mimeType: "image/webp" as const, base64: "DDDD" }];
    await askGoogle("sys", "trace this", PLACEHOLDER, spy, att);
    const body = JSON.parse(raw);
    expect(body.contents[0].parts).toEqual([
      { text: "trace this" },
      { inline_data: { mime_type: "image/webp", data: "DDDD" } },
    ]);
  });
});
