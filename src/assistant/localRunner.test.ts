import { describe, expect, it } from "vitest";
import {
  LOCAL_ENDPOINTS,
  detectLocalRunner,
  modelsIn,
  probeLocal,
  type FetchLike,
} from "./localRunner";

/**
 * §7.3's default provider is LOCAL if one is running, and if none is, the panel
 * explains rather than fails. **So "none" is an ANSWER here, never an error.**
 */
const ok = (body: unknown): FetchLike => async () => ({ ok: true, json: async () => body });
const OLLAMA = { models: [{ name: "llama3.2" }, { name: "qwen2.5" }] };
const OPENAI_SHAPE = { data: [{ id: "local-model" }] };

/** Answer per URL, so the table's ORDER can be driven. */
const perUrl = (map: Record<string, unknown>): FetchLike => async (url) => {
  const hit = Object.entries(map).find(([k]) => url.includes(k));
  if (!hit) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => hit[1] };
};

describe("reading a runner's model list", () => {
  it("takes Ollama's shape and the OpenAI-compatible one", () => {
    expect(modelsIn(OLLAMA)).toEqual(["llama3.2", "qwen2.5"]);
    expect(modelsIn(OPENAI_SHAPE)).toEqual(["local-model"]);
  });

  /** ⚠ A response from a process Draft did not start — assume nothing about it. */
  it("survives every shape a foreign server can send", () => {
    for (const body of [null, undefined, 7, "x", [], {}, { models: 3 }, { data: "no" }]) {
      expect(modelsIn(body), JSON.stringify(body) ?? "undefined").toEqual([]);
    }
    expect(modelsIn({ models: [null, 3, {}, { name: 7 }, { name: "" }, { name: "keep" }] })).toEqual(
      ["keep"],
    );
  });
});

describe("probing one endpoint", () => {
  const one = LOCAL_ENDPOINTS[0]!;

  it("finds a runner that answers with models", async () => {
    const found = await probeLocal(one, ok(OLLAMA));
    expect(found?.models).toEqual(["llama3.2", "qwen2.5"]);
    expect(found?.endpoint.name).toBe(one.name);
  });

  /**
   * ⚠⚠ **An EMPTY install is not a runner.** Ollama installed with nothing
   * pulled answers 200 and `{ models: [] }` — defaulting the drafter onto a
   * provider that cannot answer, with the panel saying all is well, is worse
   * than telling them what to do.
   */
  it("a server with NO models is not found", async () => {
    expect(await probeLocal(one, ok({ models: [] }))).toBeNull();
  });

  it("a refused connection is 'not there', not an error", async () => {
    const refuse: FetchLike = () => Promise.reject(new Error("ECONNREFUSED"));
    await expect(probeLocal(one, refuse)).resolves.toBeNull();
  });

  it("a non-ok response is 'not there'", async () => {
    const five: FetchLike = async () => ({ ok: false, json: async () => OLLAMA });
    expect(await probeLocal(one, five)).toBeNull();
  });

  it("a body that will not parse is 'not there'", async () => {
    const bad: FetchLike = async () => ({
      ok: true,
      json: () => Promise.reject(new SyntaxError("unexpected <")),
    });
    expect(await probeLocal(one, bad)).toBeNull();
  });

  /** ⚠ A drafter must not wait on a socket that accepts and never answers. */
  it("a server that never answers times out and is 'not there'", async () => {
    const hang: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    expect(await probeLocal(one, hang, 5)).toBeNull();
  });

  it("the abort is fired, rather than the timeout being decorative", async () => {
    const seen: AbortSignal[] = [];
    const hang: FetchLike = (_url, init) =>
      new Promise((_r, reject) => {
        if (init?.signal) seen.push(init.signal);
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await probeLocal(LOCAL_ENDPOINTS[0]!, hang, 5);
    expect(seen[0]?.aborted).toBe(true);
  });
});

describe("⚠⚠ choosing between runners", () => {
  it("none running is null, which is an answer", async () => {
    const nothing: FetchLike = () => Promise.reject(new Error("ECONNREFUSED"));
    expect(await detectLocalRunner(nothing)).toBeNull();
  });

  it("finds the one that is up, wherever it sits in the table", async () => {
    const third = LOCAL_ENDPOINTS[2]!;
    const found = await detectLocalRunner(perUrl({ [third.base]: OPENAI_SHAPE }));
    expect(found?.endpoint.name).toBe(third.name);
  });

  /**
   * ⚠⚠ **TABLE ORDER, NOT WHICHEVER ANSWERED FIRST.** `Promise.race` would make
   * the choice depend on which process happened to be quicker — so two runners
   * up on one machine would give a different default on different days.
   */
  it("two running: the table's order decides, not the wire's", async () => {
    const both = perUrl({
      [LOCAL_ENDPOINTS[0]!.base]: OLLAMA,
      [LOCAL_ENDPOINTS[1]!.base]: OPENAI_SHAPE,
    });
    // ⚠ Make the FIRST one slower, so a race would pick the second.
    const slowFirst: FetchLike = async (url, init) => {
      if (url.includes(LOCAL_ENDPOINTS[0]!.base)) await new Promise((r) => setTimeout(r, 20));
      return both(url, init);
    };
    expect((await detectLocalRunner(slowFirst))?.endpoint.name).toBe(LOCAL_ENDPOINTS[0]!.name);
  });

  /** ⚠ Every endpoint is probed, so a later one being up is not missed. */
  it("probes every endpoint in the table", async () => {
    const seen: string[] = [];
    const spy: FetchLike = async (url) => {
      seen.push(url);
      return { ok: false, json: async () => ({}) };
    };
    await detectLocalRunner(spy);
    expect(seen.length).toBe(LOCAL_ENDPOINTS.length);
  });
});

describe("⚠ the endpoint table is dated, because a default port is somebody else's decision", () => {
  it("every row carries the date it was checked, and a loopback address", () => {
    for (const e of LOCAL_ENDPOINTS) {
      expect(e.knownOn, e.name).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // ⚠⚠ 127.0.0.1 explicitly: a probe that could reach off the machine would
      // make "nothing leaves the machine" false in the one place it is promised.
      expect(e.base, e.name).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      // ⚠ The how-to lives beside the row rather than in a translated sentence,
      // so it dates with the port. A row with no route out of "not running"
      // leaves the panel with nothing actionable to show.
      expect(e.docs, e.name).toMatch(/^https:\/\//);
      // ⚠⚠ A COMMAND or nothing. A command is lowercase; a sentence is not —
      // and a sentence here is an English string outside the catalogue, which
      // the drafter-facing census caught the first time round.
      if (e.pull !== null) expect(e.pull, e.name).toBe(e.pull.toLowerCase());
    }
  });
});
