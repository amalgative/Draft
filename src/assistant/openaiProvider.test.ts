import { describe, expect, it } from "vitest";
import "../commands/registry";
import {
  askOpenAi,
  OPENAI_MAX_TOKENS,
  OPENAI_MODEL,
  OPENAI_SPEC,
  OPENAI_URL,
  openaiStopIn,
  openaiTextIn,
} from "./openaiProvider";
import { ASSISTANT_PROVIDERS, isBuilt, providerById } from "./providers";
import type { FetchLike } from "./localRunner";

const PLACEHOLDER = "placeholder-not-a-credential";

const PROPOSAL_JSON = JSON.stringify({
  note: "Added line",
  commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
});

const ANSWERED = {
  choices: [{ message: { content: PROPOSAL_JSON }, finish_reason: "stop" }],
};

const responding = (body: unknown, status = 200): FetchLike => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe("openaiTextIn and openaiStopIn", () => {
  it("extracts choices[0].message.content when non-empty and returns null otherwise", () => {
    expect(openaiTextIn(ANSWERED)).toBe(PROPOSAL_JSON);
    expect(openaiTextIn({ choices: [{ message: { content: "" } }] })).toBeNull();
    expect(openaiTextIn({ choices: [] })).toBeNull();
    expect(openaiTextIn(null)).toBeNull();
  });

  it("maps finish_reason content_filter and length to declined and truncated", () => {
    expect(openaiStopIn({ choices: [{ finish_reason: "content_filter" }] })).toBe("declined");
    expect(openaiStopIn({ choices: [{ finish_reason: "length" }] })).toBe("truncated");
    expect(openaiStopIn({ choices: [{ finish_reason: "stop" }] })).toBeNull();
  });
});

describe("askOpenAi", () => {
  it("sends key only in Authorization Bearer header and never in URL", async () => {
    let url = "";
    let headers: Record<string, string> | undefined;
    let body = "";
    const spy: FetchLike = async (u, init) => {
      url = u;
      headers = init?.headers;
      body = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const res = await askOpenAi("sys", "draw a line", PLACEHOLDER, spy);
    expect(url).toBe(OPENAI_URL);
    expect(url).not.toContain(PLACEHOLDER);
    expect(headers?.authorization).toBe(`Bearer ${PLACEHOLDER}`);
    const parsed = JSON.parse(body);
    expect(parsed.model).toBe(OPENAI_MODEL);
    expect(parsed.max_completion_tokens).toBe(OPENAI_MAX_TOKENS);
    expect(res).toMatchObject({ ok: true, proposal: { note: "Added line" } });
  });

  it("maps HTTP errors and stop reasons honestly without leaking credentials", async () => {
    await expect(askOpenAi("s", "q", PLACEHOLDER, responding({}, 401))).resolves.toMatchObject({
      ok: false,
      refusal: "bad-key",
    });
    await expect(askOpenAi("s", "q", PLACEHOLDER, responding({}, 429))).resolves.toMatchObject({
      ok: false,
      refusal: "rate-limited",
    });
    await expect(askOpenAi("s", "q", PLACEHOLDER, responding({}, 503))).resolves.toMatchObject({
      ok: false,
      refusal: "provider-down",
    });
    await expect(
      askOpenAi(
        "s",
        "q",
        PLACEHOLDER,
        responding({ choices: [{ message: { content: "" }, finish_reason: "content_filter" }] }),
      ),
    ).resolves.toMatchObject({ ok: false, refusal: "declined" });
    await expect(
      askOpenAi(
        "s",
        "q",
        PLACEHOLDER,
        responding({ choices: [{ message: { content: "{bad" }, finish_reason: "length" }] }),
      ),
    ).resolves.toMatchObject({ ok: false, refusal: "truncated" });
  });

  it("returns no-key with zero fetch calls when key is null", async () => {
    let calls = 0;
    const spy: FetchLike = async () => {
      calls++;
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await expect(askOpenAi("s", "q", null, spy)).resolves.toMatchObject({
      ok: false,
      refusal: "no-key",
    });
    expect(calls).toBe(0);
    expect(OPENAI_SPEC.name).toBe("openai");
  });

  it("wires the openai row in ASSISTANT_PROVIDERS", async () => {
    const row = providerById("openai")!;
    expect(isBuilt(row)).toBe(true);
    expect(row.leavesTheMachine).toBe(true);
    expect(row.needsKey).toBe(true);
    let auth = "";
    const spy: FetchLike = async (_u, init) => {
      auth = init?.headers?.authorization ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const r = await row.ask!("draw a line", { runner: null, model: null, key: PLACEHOLDER, fetch: spy });
    expect(auth).toBe(`Bearer ${PLACEHOLDER}`);
    expect(r).toMatchObject({ ok: true });
    expect(ASSISTANT_PROVIDERS.some((p) => p.id === "openai" && isBuilt(p))).toBe(true);
  });

  it("sends multimodal image_url content when attachments are provided", async () => {
    let raw = "";
    const spy: FetchLike = async (_u, init) => {
      raw = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const att = [{ id: "1", name: "s.png", mimeType: "image/png" as const, base64: "CCCC" }];
    await askOpenAi("sys", "trace this", PLACEHOLDER, spy, att);
    const body = JSON.parse(raw);
    expect(body.messages[1].content).toEqual([
      { type: "text", text: "trace this" },
      { type: "image_url", image_url: { url: "data:image/png;base64,CCCC" } },
    ]);
  });
});
