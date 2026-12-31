import { describe, expect, it } from "vitest";
import "../commands/registry";
import { LOCAL_ENDPOINTS, type FetchLike, type LocalRunner } from "./localRunner";
import { askLocal, chatBody, commandCatalogue, contentIn, systemPrompt } from "./localAsk";

/**
 * Asking a local model, with no model.
 *
 * ⚠⚠ **Everything a real runner would do is injected**, because there is none
 * here and there will not be one in CI. **What is testable is the whole of
 * Draft's judgement**: what it sends, what it makes of what comes back, and —
 * mostly — what it refuses.
 */
const runner = (i = 0): LocalRunner => ({ endpoint: LOCAL_ENDPOINTS[i]!, models: ["m"] });

const answering = (content: unknown, ollama = true): FetchLike => async () => ({
  ok: true,
  json: async () => (ollama ? { message: { content } } : { choices: [{ message: { content } }] }),
});

const GOOD = JSON.stringify({
  commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
  note: "One wall.",
});

describe("what the model is told", () => {
  /** ⚠⚠ From the REGISTRY, so a renamed command cannot leave the prompt stale. */
  it("the catalogue is built from the registry and holds all non-restricted commands with effect tags", () => {
    const cat = commandCatalogue();
    expect(cat).toContain("[drawing] draw.line");
    expect(cat).toContain("[read] inquiry.list");
    expect(cat).toContain("[view] view.pane3d");
    expect(cat).toContain("[confirm] file.save");
    expect(cat).not.toContain("settings.aikey");
    expect(cat).not.toContain("settings.assistant");
    expect(cat).not.toContain("file.quit");
    expect(cat.split("\n").length).toBe(543);
  });

  it("encodes image attachments cleanly for Ollama and OpenAI-compatible runners", () => {
    const att = [{ id: "a1", name: "sketch.png", mimeType: "image/png" as const, base64: "AAAA" }];
    const plain = chatBody(runner(0), "m", "hi") as { messages: Array<Record<string, unknown>> };
    expect(plain.messages[1]).toEqual({ role: "user", content: "hi" });

    const ollamaImg = chatBody(runner(0), "m", "hi", undefined, att) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(ollamaImg.messages[1]).toEqual({ role: "user", content: "hi", images: ["AAAA"] });

    const oaiImg = chatBody(runner(1), "m", "hi", undefined, att) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(oaiImg.messages[1]?.content).toEqual([
      { type: "text", text: "hi" },
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
    ]);
  });

  it("the system prompt carries the catalogue and asks for JSON", () => {
    const p = systemPrompt();
    expect(p).toContain("draw.line");
    expect(p).toContain("commands");
  });

  /** ⚠ Two dialects, and the difference is not cosmetic — see `stream`. */
  it("speaks each runner's own wire", () => {
    const ollama = chatBody(runner(0), "m", "hatch this") as Record<string, unknown>;
    const openai = chatBody(runner(1), "m", "hatch this") as Record<string, unknown>;
    expect(ollama.format).toBe("json");
    expect(openai.response_format).toEqual({ type: "json_object" });
    // ⚠⚠ Streaming off in BOTH: a streamed body arrives as fragments and one
    // json() reads only the first.
    expect(ollama.stream).toBe(false);
    expect(openai.stream).toBe(false);
  });
});

describe("reading the answer", () => {
  it("takes both shapes", () => {
    expect(contentIn({ message: { content: "x" } })).toBe("x");
    expect(contentIn({ choices: [{ message: { content: "y" } }] })).toBe("y");
  });

  it("survives every shape a foreign server can send", () => {
    for (const body of [null, 7, "x", [], {}, { message: 3 }, { choices: [] }, { choices: [{}] }]) {
      expect(contentIn(body), JSON.stringify(body) ?? "undefined").toBeNull();
    }
  });
});

describe("⚠⚠ asking, and what it refuses", () => {
  it("a good answer becomes a proposal", async () => {
    const r = await askLocal(runner(), "m", "draw a wall", answering(GOOD));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.proposal.commands[0]?.id).toBe("draw.line");
  });

  it("the OpenAI shape works too", async () => {
    const r = await askLocal(runner(1), "m", "draw a wall", answering(GOOD, false));
    expect(r.ok).toBe(true);
  });

  /**
   * ⚠⚠ **A model answering with PROSE is a refusal, not a crash.** Small local
   * models ignore a format instruction routinely, and it is an ordinary Tuesday
   * the drafter should be told about plainly.
   */
  it("prose instead of JSON is refused, and quotes what it said", async () => {
    const r = await askLocal(runner(), "m", "?", answering("Sure! I can help with that."));
    expect(r).toMatchObject({ ok: false, refusal: "not-json" });
    if (!r.ok && "detail" in r) expect(r.detail).toContain("Sure!");
  });

  it("a server that refuses the request is unreachable, not an error", async () => {
    const bad: FetchLike = async () => ({ ok: false, json: async () => ({}) });
    await expect(askLocal(runner(), "m", "?", bad)).resolves.toMatchObject({
      ok: false,
      refusal: "unreachable",
    });
  });

  it("a rejected connection is unreachable", async () => {
    const dead: FetchLike = () => Promise.reject(new Error("ECONNREFUSED"));
    await expect(askLocal(runner(), "m", "?", dead)).resolves.toMatchObject({
      refusal: "unreachable",
    });
  });

  it("an answer with no content at all is named", async () => {
    const empty: FetchLike = async () => ({ ok: true, json: async () => ({}) });
    await expect(askLocal(runner(), "m", "?", empty)).resolves.toMatchObject({
      refusal: "no-content",
    });
  });

  /** ⚠ A model naming a command that does not exist is refused by the parser. */
  it("an invented command is refused with its name", async () => {
    const r = await askLocal(
      runner(),
      "m",
      "?",
      answering(JSON.stringify({ commands: [{ id: "draw.squarewall", answers: [] }] })),
    );
    expect(r).toMatchObject({ ok: false, refusal: "unknown-command", detail: "draw.squarewall" });
  });

  /** ⚠⚠ And a REAL command that is not proposable — the one that matters. */
  it("a model that proposes SAVE is refused", async () => {
    const r = await askLocal(
      runner(),
      "m",
      "?",
      answering(JSON.stringify({ commands: [{ id: "settings.aikey", answers: [] }] })),
    );
    expect(r).toMatchObject({ ok: false, refusal: "not-proposable" });
  });

  /** ⚠ A model that never answers must not hold the drafter forever. */
  it("a server that never answers times out", async () => {
    const hang: FetchLike = (_u, init) =>
      new Promise((_r, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(askLocal(runner(), "m", "?", hang, 5)).resolves.toMatchObject({
      refusal: "unreachable",
    });
  });

  it("⚠ it POSTs, with a JSON body, to the runner's own chat path", async () => {
    let seen: { url: string; method?: string; body?: string } | null = null;
    const spy: FetchLike = async (url, init) => {
      seen = { url, method: init?.method, body: init?.body };
      return { ok: true, json: async () => ({ message: { content: GOOD } }) };
    };
    await askLocal(runner(), "m", "draw a wall", spy);
    expect(seen!.url).toBe("http://127.0.0.1:11434/api/chat");
    expect(seen!.method).toBe("POST");
    expect(JSON.parse(seen!.body!).messages[1].content).toBe("draw a wall");
  });
});
