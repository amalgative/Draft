import { describe, expect, it } from "vitest";
import "../commands/registry";
import {
  CLAUDE_API_VERSION,
  CLAUDE_MAX_TOKENS,
  CLAUDE_MODEL,
  CLAUDE_PRICING,
  CLAUDE_URL,
  askClaude,
  claudeStopIn,
  claudeTextIn,
} from "./claudeProvider";
import { ASSISTANT_PROVIDERS, isBuilt, providerById } from "./providers";
import type { FetchLike } from "./localRunner";

/**
 * The first row that is not on this machine.
 *
 * ⛔⛔ **EVERY FIXTURE BELOW WAS TYPED BY HAND FROM THE VENDOR'S PUBLISHED
 * REQUEST AND RESPONSE SHAPES. NOTHING HERE CALLED AN API AND NO KEY EXISTS.**
 * `PLACEHOLDER` is a string chosen to be obviously not a credential.
 *
 * ⚠⚠ **THE CEILING, STATED RATHER THAN IMPLIED.** A recorded fixture proves
 * Draft reads THAT SHAPE correctly. It cannot prove the shape is the one the
 * endpoint sends, because the only thing that would is a request nobody here can
 * make. **So a green run here is a witness about this file, not about the
 * vendor** — and if the shape below is wrong, every case still passes while the
 * feature is broken for every drafter. The four open questions are listed in
 * `claudeProvider.ts`; this note is here so a reader of the TESTS meets them too.
 */

const PLACEHOLDER = "placeholder-not-a-credential";

const GOOD = JSON.stringify({
  commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
  note: "One wall.",
});

/**
 * A complete success response, in the documented shape.
 *
 * ⚠⚠ **THE `thinking` BLOCK IS FIRST ON PURPOSE.** This model thinks by default,
 * so a text block at index 0 is the exception rather than the rule — **and a
 * reader written as `content[0].text` would answer `no-content` for a perfectly
 * good proposal, on exactly the requests that thought hardest.**
 */
const ANSWERED = {
  id: "msg_fixture",
  type: "message",
  role: "assistant",
  model: CLAUDE_MODEL,
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text: GOOD },
  ],
  stop_reason: "end_turn",
  stop_details: null,
  usage: { input_tokens: 1200, output_tokens: 64 },
};

const responding = (body: unknown, status = 200): FetchLike => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe("what Draft sends", () => {
  it("⚠ POSTs JSON to the documented endpoint, over https", async () => {
    let seen: { url: string; method?: string; headers?: Record<string, string> } | null = null;
    const spy: FetchLike = async (url, init) => {
      seen = { url, method: init?.method, headers: init?.headers };
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await askClaude("sys", "draw a wall", PLACEHOLDER, spy);
    expect(seen!.url).toBe(CLAUDE_URL);
    expect(seen!.method).toBe("POST");
    // ⚠ Not `http`. This is the one connection in the assistant that is not
    // loopback, and it is the whole of what leaves the machine.
    expect(CLAUDE_URL.startsWith("https://")).toBe(true);
  });

  it("⚠⚠ the key is a header, the version is pinned, and neither is in the URL", async () => {
    let seen: { url: string; headers?: Record<string, string> } | null = null;
    const spy: FetchLike = async (url, init) => {
      seen = { url, headers: init?.headers };
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await askClaude("sys", "q", PLACEHOLDER, spy);
    expect(seen!.headers!["x-api-key"]).toBe(PLACEHOLDER);
    expect(seen!.headers!["content-type"]).toBe("application/json");
    /**
     * ⚠⚠ **PINNED, because an unpinned request is one whose shape can move
     * under a build that has already shipped.** A vendor's API version is a
     * MEASUREMENT like the local ports and the prices.
     */
    expect(seen!.headers!["anthropic-version"]).toBe(CLAUDE_API_VERSION);
    expect(seen!.headers!["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(seen!.url).not.toContain(PLACEHOLDER);
  });

  it("the body carries the model, a cap, the system prompt and the question", async () => {
    let raw: string | undefined;
    const spy: FetchLike = async (_u, init) => {
      raw = init?.body;
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await askClaude("THE SYSTEM PROMPT", "draw a wall", PLACEHOLDER, spy);
    const body = JSON.parse(raw!);
    expect(body.model).toBe(CLAUDE_MODEL);
    expect(body.max_tokens).toBe(CLAUDE_MAX_TOKENS);
    expect(body.system).toBe("THE SYSTEM PROMPT");
    expect(body.messages).toEqual([{ role: "user", content: "draw a wall" }]);
  });

  /**
   * ⚠⚠ **THE ABSENCES ARE THE CLAIM.** `temperature`, `top_p` and `top_k` were
   * removed from this model family and sending one is a 400; `thinking` with a
   * token budget is likewise. **A field added here by somebody carrying a habit
   * forward from an older API would take every request down**, and the failure
   * would read as `rejected`, which names the request without naming the field.
   */
  it("⚠⚠ sends no sampling parameters and no thinking budget", async () => {
    let raw: string | undefined;
    const spy: FetchLike = async (_u, init) => {
      raw = init?.body;
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await askClaude("s", "q", PLACEHOLDER, spy);
    const body = JSON.parse(raw!);
    for (const gone of ["temperature", "top_p", "top_k", "thinking"]) {
      expect(body[gone], `${gone} was removed from this model family`).toBeUndefined();
    }
  });

  it("⚠ the cap is not lowballed: a truncated proposal is a refusal a drafter cannot act on", () => {
    // A bound rather than a size. 20 commands of JSON is far smaller than this;
    // the cap exists to stop a runaway, and an answer cut off at it is JSON that
    // stops mid-string.
    expect(CLAUDE_MAX_TOKENS).toBeGreaterThanOrEqual(4096);
  });
});

describe("⚠⚠ what Draft makes of the answer", () => {
  it("reads the text block even when a thinking block comes first", () => {
    expect(claudeTextIn(ANSWERED)).toBe(GOOD);
  });

  /**
   * ⚠⚠ **A MUTANT THAT READS `content[0]` DIES HERE AND NOWHERE ELSE.** Every
   * other case in this file uses `ANSWERED`, whose text block is second — so
   * this pair is what tells "reads the first block" from "reads the text block".
   */
  it("⚠ a response whose ONLY block is text reads the same — so index is not the rule", () => {
    expect(claudeTextIn({ content: [{ type: "text", text: GOOD }] })).toBe(GOOD);
    expect(claudeTextIn({ content: [{ type: "thinking", thinking: "" }] })).toBeNull();
  });

  it("joins several text blocks rather than taking one", () => {
    const split = { content: [{ type: "text", text: '{"com' }, { type: "text", text: 'mands":[]}' }] };
    expect(claudeTextIn(split)).toBe('{"commands":[]}');
  });

  /** ⚠ Every element checked — this is a process Draft did not start. */
  it("a shape that is not the documented one is null, never a throw", () => {
    for (const junk of [null, undefined, 42, "text", [], {}, { content: "no" }, { content: [7] }]) {
      expect(claudeTextIn(junk)).toBeNull();
    }
    expect(claudeTextIn({ content: [{ type: "text" }] })).toBeNull();
    expect(claudeTextIn({ content: [{ type: "text", text: 7 }] })).toBeNull();
  });

  /**
   * ⚠⚠ **EMPTY TEXT IS NO CONTENT, not an empty answer.** An empty string would
   * reach `JSON.parse`, throw, and be reported as `not-json` — blaming the model
   * for ignoring a format instruction while it said nothing at all.
   */
  it("⚠ text blocks that are all empty are no-content", () => {
    expect(claudeTextIn({ content: [{ type: "text", text: "" }] })).toBeNull();
  });

  it("the two stop reasons that are not failures are read, and nothing else is", () => {
    expect(claudeStopIn({ stop_reason: "refusal" })).toBe("declined");
    expect(claudeStopIn({ stop_reason: "max_tokens" })).toBe("truncated");
    for (const fine of ["end_turn", "tool_use", "stop_sequence", "pause_turn", null, undefined]) {
      expect(claudeStopIn({ stop_reason: fine }), String(fine)).toBeNull();
    }
    // ⚠⚠ A value the vendor adds next year must not take the feature down.
    expect(claudeStopIn({ stop_reason: "something_added_later" })).toBeNull();
    for (const junk of [null, undefined, 42, [], "x"]) expect(claudeStopIn(junk)).toBeNull();
  });
});

describe("end to end, against recorded shapes", () => {
  it("a documented success becomes a proposal", async () => {
    const r = await askClaude("s", "q", PLACEHOLDER, responding(ANSWERED));
    expect(r).toMatchObject({ ok: true });
    const p = (r as unknown as { proposal: { commands: { id: string }[]; note: string } }).proposal;
    expect(p.commands[0]!.id).toBe("draw.line");
    expect(p.note).toBe("One wall.");
  });

  /**
   * The documented error envelope.
   *
   * ⚠ It is a fixture for the transport's behaviour, not for the envelope's:
   * `askCloud` does not read the body at all, which is what `cloudAsk.test.ts`
   * asserts. Written out here because a reader would otherwise assume Draft
   * parses it, and the absence is the decision.
   */
  it("a 401 is bad-key, and the vendor's message is not repeated back", async () => {
    const envelope = {
      type: "error",
      error: { type: "authentication_error", message: "invalid x-api-key" },
      request_id: "req_fixture",
    };
    const r = await askClaude("s", "q", PLACEHOLDER, responding(envelope, 401));
    expect(r).toMatchObject({ ok: false, refusal: "bad-key", detail: null });
  });

  it("a 429 is rate-limited and a 529 is provider-down", async () => {
    await expect(askClaude("s", "q", PLACEHOLDER, responding({}, 429))).resolves.toMatchObject({
      refusal: "rate-limited",
    });
    await expect(askClaude("s", "q", PLACEHOLDER, responding({}, 529))).resolves.toMatchObject({
      refusal: "provider-down",
    });
  });

  it("⚠⚠ a safety decline is HTTP 200 and is reported as declined", async () => {
    const declined = {
      ...ANSWERED,
      content: [{ type: "text", text: "" }],
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber", explanation: "" },
    };
    await expect(askClaude("s", "q", PLACEHOLDER, responding(declined))).resolves.toMatchObject({
      ok: false,
      refusal: "declined",
    });
  });

  it("⚠⚠ an answer cut off at the cap is HTTP 200 and is reported as truncated", async () => {
    const cut = {
      ...ANSWERED,
      content: [{ type: "text", text: '{"commands":[{"id":"draw.li' }],
      stop_reason: "max_tokens",
    };
    await expect(askClaude("s", "q", PLACEHOLDER, responding(cut))).resolves.toMatchObject({
      ok: false,
      refusal: "truncated",
    });
  });

  it("prose instead of JSON is not-json, with the model's own words", async () => {
    const chatty = { ...ANSWERED, content: [{ type: "text", text: "Sure, I'll draw that." }] };
    await expect(askClaude("s", "q", PLACEHOLDER, responding(chatty))).resolves.toMatchObject({
      refusal: "not-json",
      detail: "Sure, I'll draw that.",
    });
  });

  it("no key is no-key, with no request made", async () => {
    let called = 0;
    const spy: FetchLike = async () => {
      called++;
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    await expect(askClaude("s", "q", null, spy)).resolves.toMatchObject({ refusal: "no-key" });
    expect(called).toBe(0);
  });
});

describe("⚠ the row in the table is this implementation", () => {
  it("the row is built, leaves the machine, and needs a key", () => {
    const row = providerById("claude")!;
    expect(isBuilt(row)).toBe(true);
    expect(row.leavesTheMachine).toBe(true);
    expect(row.needsKey).toBe(true);
  });

  /**
   * ⚠⚠ **THE ROW'S `ask` IS REACHED, not merely present.** `isBuilt` only says
   * the field is non-null; *testing the ingredients is not testing the wiring*,
   * and a row pointing at the wrong implementation would satisfy every case
   * above and below this one.
   */
  it("⚠ the row's ask reaches THIS implementation, with the key from the io", async () => {
    let header: string | undefined;
    const spy: FetchLike = async (_u, init) => {
      header = init?.headers?.["x-api-key"];
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const row = providerById("claude")!;
    const r = await row.ask!("q", { runner: null, model: null, key: PLACEHOLDER, fetch: spy });
    expect(header, "the row did not reach askClaude, or dropped io.key").toBe(PLACEHOLDER);
    expect(r).toMatchObject({ ok: true });
  });

  /**
   * ⚠⚠ **THE SYSTEM PROMPT IS THE REGISTRY'S, not a second one.** A cloud model
   * told about a different set of commands proposes from it and is refused by
   * `parseProposal` for a reason the drafter cannot see. The catalogue is what
   * makes the two prompts the same prompt.
   */
  it("⚠ the row sends the registry-built catalogue, not a hand-written list", async () => {
    let raw: string | undefined;
    const spy: FetchLike = async (_u, init) => {
      raw = init?.body;
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const row = providerById("claude")!;
    await row.ask!("q", { runner: null, model: null, key: PLACEHOLDER, fetch: spy });
    const system = JSON.parse(raw!).system as string;
    expect(system).toContain("draw.line");
    expect(system).not.toContain("settings.aikey");
  });

  it("sends multimodal image blocks when attachments are provided", async () => {
    let raw = "";
    const spy: FetchLike = async (_u, init) => {
      raw = init?.body ?? "";
      return { ok: true, status: 200, json: async () => ANSWERED };
    };
    const att = [{ id: "1", name: "vp.jpg", mimeType: "image/jpeg" as const, base64: "BBBB" }];
    await askClaude("sys", "describe", PLACEHOLDER, spy, att);
    const body = JSON.parse(raw);
    expect(body.messages[0].content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "BBBB" } },
      { type: "text", text: "describe" },
    ]);
  });

  it("⚠ a row that stays on the machine is not this one — the table decides, not a name", () => {
    const leaving = ASSISTANT_PROVIDERS.filter((p) => p.leavesTheMachine && isBuilt(p));
    expect(leaving.map((p) => p.id)).toContain("claude");
  });
});

describe("⛔ the prices are a measurement, and this one's provenance is weak", () => {
  /**
   * ⛔⛔ **`pricedOn` IS THE CACHE'S DATE, NOT A READING OF THE VENDOR'S PAGE**,
   * which is what the field's own documentation asks for. The figures came from
   * a cached model table stating `cached: 2026-06-24`. **This case cannot check
   * provenance** — no test can — so it checks the two things it can: that the
   * date is there and in the past, and that nothing renders the number yet.
   */
  it("the figures carry a date, and the date is not in the future", () => {
    expect(CLAUDE_PRICING.pricedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(CLAUDE_PRICING.pricedOn <= new Date().toISOString().slice(0, 10)).toBe(true);
    expect(CLAUDE_PRICING.currency).toBe("USD");
    expect(CLAUDE_PRICING.model).toBe(CLAUDE_MODEL);
    expect(CLAUDE_PRICING.outputPerMillionTokens).toBeGreaterThan(
      CLAUDE_PRICING.inputPerMillionTokens,
    );
  });

  /**
   * ⚠⚠ **A PIN ON THE STATE OF THE WORLD, and it is meant to go red.** It was
   * ruled that the panel shows a running cost per drawing; **nothing reads `pricing`
   * anywhere in the app today**, which is the only reason a figure with a weak
   * date is survivable. **The day a cost display lands, this case fails and says
   * to re-read the prices from the vendor's page first.**
   */
  it("⛔ nothing in the app renders a price yet — re-read the figures before one does", async () => {
    // @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
    const { readFileSync, readdirSync } = await import("node:fs");
    const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);
    const readers: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}${e.name}`;
        if (e.isDirectory()) walk(`${full}/`);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
          const text = readFileSync(full, "utf8") as string;
          // ⚠ The two FIELDS, not the word "pricing": the table declares them
          // and the one thing that matters is whether a number reaches a screen.
          if (/PerMillionTokens\b/.test(text)) readers.push(full.slice(SRC.length));
        }
      }
    };
    walk(SRC);
    expect(readers.sort(), "a price is being read — re-read the vendor's page and re-date it").
      toEqual(["assistant/claudeProvider.ts", "assistant/providers.ts"]);
  });
});
