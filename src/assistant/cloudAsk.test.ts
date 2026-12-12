import { describe, expect, it } from "vitest";
import "../commands/registry";
import { ASK_REFUSALS } from "./askRefusal";
import { CLOUD_ASK_TIMEOUT_MS, askCloud, httpRefusal, type CloudSpec } from "./cloudAsk";
import type { FetchLike } from "./localRunner";

/**
 * Asking a provider that is not on this machine, with nothing to ask.
 *
 * ⛔⛔ **NO KEY EXISTS ANYWHERE IN THIS SUITE, THIS REPOSITORY, OR THE SESSION
 * THAT WROTE IT, AND NOTHING HERE MAKES A LIVE REQUEST.** `PLACEHOLDER` below is
 * a made-up string chosen to be obviously not a credential; the fixtures were
 * typed by hand from the vendors' published request and response shapes.
 *
 * ⚠⚠ **SO WHAT THIS FILE PROVES IS EXACTLY ONE HALF: Draft's judgement.** What
 * it sends, what it makes of what comes back, and — mostly — what it refuses.
 * **It proves nothing about whether a real endpoint accepts the request or
 * produces the response**, and no amount of further cases here would change
 * that. `claudeProvider.ts` lists the four questions only a key can settle.
 *
 * ⚠ The spec below is a FICTION on purpose: `cloudAsk` is the half that is the
 * same for every vendor, so gating it against a real vendor's shape would tie a
 * generic case to a particular row. `claudeProvider.test.ts` drives the real one.
 */

/** ⚠ Deliberately not shaped like any vendor's key. It is never sent anywhere real. */
const PLACEHOLDER = "placeholder-not-a-credential";

const GOOD = JSON.stringify({
  commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
  note: "One wall.",
});

/** ⚠ A made-up vendor, so nothing here depends on a particular row's shape. */
const SPEC: CloudSpec = {
  name: "fixture",
  url: "https://example.invalid/v1/ask",
  headers: (key) => ({ "content-type": "application/json", "x-fixture-key": key }),
  body: (system, question) => ({ system, messages: [{ role: "user", content: question }] }),
  textIn: (body) => {
    const t = (body as { text?: unknown } | null)?.text;
    return typeof t === "string" ? t : null;
  },
  stopIn: (body) => {
    const s = (body as { stop?: unknown } | null)?.stop;
    if (s === "refusal") return "declined";
    if (s === "cap") return "truncated";
    return null;
  },
};

const answering = (body: unknown, status = 200): FetchLike => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const failing = (status: number): FetchLike => async () => ({
  ok: false,
  status,
  json: async () => ({ type: "error", error: { type: "x", message: PLACEHOLDER } }),
});

describe("⚠⚠ the key: where it goes, and every place it must not", () => {
  it("a missing key is answered WITHOUT touching the wire", async () => {
    let called = 0;
    const spy: FetchLike = async () => {
      called++;
      return { ok: true, status: 200, json: async () => ({ text: GOOD }) };
    };
    const r = await askCloud(SPEC, null, "sys", "q", spy);
    expect(r).toMatchObject({ ok: false, refusal: "no-key", detail: null });
    /**
     * ⚠⚠ **THE ASSERTION THAT MATTERS IS THE COUNT.** Returning `no-key` while
     * still sending an empty credential would get a 401 back and be reported as
     * `bad-key` — *"the key you gave is wrong"* about a key never given.
     */
    expect(called, "a missing key must not produce a request").toBe(0);
  });

  it("an EMPTY key is a missing key, not a key", async () => {
    let called = 0;
    const spy: FetchLike = async () => {
      called++;
      return { ok: true, status: 200, json: async () => ({ text: GOOD }) };
    };
    expect(await askCloud(SPEC, "", "sys", "q", spy)).toMatchObject({ refusal: "no-key" });
    expect(called).toBe(0);
  });

  it("⚠⚠ the key travels in a HEADER and is absent from the URL", async () => {
    let seen: { url: string; headers?: Record<string, string> } | null = null;
    const spy: FetchLike = async (url, init) => {
      seen = { url, headers: init?.headers };
      return { ok: true, status: 200, json: async () => ({ text: GOOD }) };
    };
    await askCloud(SPEC, PLACEHOLDER, "sys", "q", spy);
    expect(seen!.url).toBe(SPEC.url);
    // ⚠ A credential in a query string is in every proxy log on the way.
    expect(seen!.url).not.toContain(PLACEHOLDER);
    expect(seen!.headers!["x-fixture-key"]).toBe(PLACEHOLDER);
  });

  /**
   * ⚠⚠ **THE ONE THAT WOULD CATCH THE REAL MISTAKE.** The hazard is not the
   * header — it is a well-meant `detail` carrying the vendor's error body so a
   * drafter can see what went wrong. **A vendor that echoes the credential it
   * rejected would then print it into Draft's scrollable command log**, and the
   * echo would arrive from outside this repository with nothing here to stop it.
   *
   * ⚠ `failing` puts the placeholder INSIDE the error body on purpose, so a
   * version of `askCloud` that read the body would fail this case rather than
   * pass it by luck.
   */
  it("no refusal on any status carries the key, even when the error body does", async () => {
    for (const status of [400, 401, 403, 404, 413, 429, 500, 503, 529]) {
      const r = await askCloud(SPEC, PLACEHOLDER, "sys", "q", failing(status));
      expect(r.ok).toBe(false);
      // ⚠⚠ `null`, not merely "does not contain the key": on an HTTP error the
      // vendor's body is not read AT ALL, and asserting the absence of one
      // string would pass for a version that read the body and happened not to
      // echo the credential in this fixture.
      expect((r as { detail: string | null }).detail, `status ${status}`).toBeNull();
      expect(JSON.stringify(r), `status ${status} leaked the key`).not.toContain(PLACEHOLDER);
    }
  });

  it("the key is not in the BODY either — only the system prompt and the question are", async () => {
    let body: string | undefined;
    const spy: FetchLike = async (_u, init) => {
      body = init?.body;
      return { ok: true, status: 200, json: async () => ({ text: GOOD }) };
    };
    await askCloud(SPEC, PLACEHOLDER, "the system prompt", "draw a wall", spy);
    expect(body).not.toContain(PLACEHOLDER);
    expect(JSON.parse(body!).messages[0].content).toBe("draw a wall");
    expect(JSON.parse(body!).system).toBe("the system prompt");
  });
});

describe("⚠⚠ a status is eight different things to tell a drafter", () => {
  it("each status maps to the word that names its remedy", () => {
    expect(httpRefusal(401)).toBe("bad-key");
    expect(httpRefusal(403)).toBe("bad-key");
    expect(httpRefusal(404)).toBe("not-found");
    expect(httpRefusal(400)).toBe("rejected");
    expect(httpRefusal(413)).toBe("rejected");
    expect(httpRefusal(429)).toBe("rate-limited");
    expect(httpRefusal(500)).toBe("provider-down");
    expect(httpRefusal(503)).toBe("provider-down");
    // ⚠ A vendor's own overloaded code. It needs no case of its own, which is
    // the argument for a range: a status nobody here has seen still lands well.
    expect(httpRefusal(529)).toBe("provider-down");
  });

  /**
   * ⚠⚠ **THE OPTIONAL-`status` BRANCH, ASSERTED BY NAME.** `FetchLike.status`
   * is optional so that eight existing fake fetches in four suites did not have
   * to grow a field none of them is about — **and the price of that is a fake
   * which forgets it takes this branch silently.** Naming it here is what stops
   * the branch from being something reached by accident.
   */
  it("⚠ an unknown status is offline, not a guess", () => {
    expect(httpRefusal(undefined)).toBe("offline");
  });

  it("⚠ a non-ok status below 400 is offline, not rejected", () => {
    // A transport that did not deliver — a 302 nothing followed, or a fake that
    // set ok:false beside a 200. `rejected` would blame the request.
    expect(httpRefusal(302)).toBe("offline");
    expect(httpRefusal(200)).toBe("offline");
  });

  it("the mapping is reached through askCloud, not only through the helper", async () => {
    for (const [status, refusal] of [
      [401, "bad-key"],
      [429, "rate-limited"],
      [500, "provider-down"],
    ] as const) {
      await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", failing(status))).resolves.toMatchObject({
        refusal,
      });
    }
  });
});

describe("⚠⚠ HTTP 200 is not the same as an answer", () => {
  it("a safety decline is DECLINED, not no-content", async () => {
    const r = await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ stop: "refusal", text: "" }));
    expect(r).toMatchObject({ ok: false, refusal: "declined" });
  });

  /**
   * ⚠⚠ **A DECLINE MAY CARRY TEXT, AND THE STOP REASON IS READ FIRST FOR THAT
   * REASON.** With `textIn` consulted first, a decline whose text is prose reads
   * as `not-json` — the model blamed for ignoring a format instruction while it
   * was reporting a decision.
   */
  it("a decline that carries prose is still DECLINED", async () => {
    const body = { stop: "refusal", text: "I can't help with that." };
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", answering(body))).resolves.toMatchObject({
      refusal: "declined",
    });
  });

  it("an answer cut off at the cap is TRUNCATED, not not-json", async () => {
    // ⚠ Deliberately half a JSON document, which is what a cap actually yields.
    const body = { stop: "cap", text: '{"commands":[{"id":"draw.li' };
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", answering(body))).resolves.toMatchObject({
      refusal: "truncated",
    });
  });

  /**
   * ⚠⚠ **AN UNKNOWN STOP REASON MUST NOT BECOME A REFUSAL.** A value the vendor
   * adds next year would otherwise take the feature down for every request that
   * carried it, while the answer sat there parseable.
   */
  it("⚠ a stop reason nobody here has seen is parsed anyway", async () => {
    const body = { stop: "some_reason_added_later", text: GOOD };
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", answering(body))).resolves.toMatchObject({
      ok: true,
    });
  });

  it("no text at all is no-content", async () => {
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", answering({}))).resolves.toMatchObject({
      refusal: "no-content",
    });
  });

  it("prose instead of JSON is not-json, and the model's own words are the detail", async () => {
    const said = "Sure! I'll draw that wall for you.";
    const r = await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ text: said }));
    expect(r).toMatchObject({ ok: false, refusal: "not-json", detail: said });
  });

  it("⚠ a very long non-JSON answer is cut, so the command log is not flooded", async () => {
    const said = "x".repeat(5000);
    const r = await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ text: said }));
    expect((r as { detail: string }).detail.length).toBe(200);
  });
});

describe("the proposal is judged by the same file the local row uses", () => {
  it("a good answer becomes a proposal", async () => {
    const r = await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ text: GOOD }));
    expect(r).toMatchObject({ ok: true });
    const proposal = (r as unknown as { proposal: { commands: { id: string }[] } }).proposal;
    expect(proposal.commands[0]!.id).toBe("draw.line");
  });

  /**
   * ⚠⚠ **THE RESTRICTION IS NOT RE-IMPLEMENTED HERE, AND THIS PROVES IT IS NOT
   * BYPASSED EITHER.** A second place deciding what a proposal may contain is
   * how a cloud row comes to run commands the local row cannot.
   */
  it("⚠ a command outside the proposable families is refused, on this path too", async () => {
    const bad = JSON.stringify({ commands: [{ id: "settings.aikey", answers: [] }] });
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ text: bad }))).resolves
      .toMatchObject({ refusal: "not-proposable", detail: "settings.aikey" });
  });

  it("⚠ a command the registry does not have is refused, on this path too", async () => {
    const bad = JSON.stringify({ commands: [{ id: "draw.squarewall", answers: [] }] });
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ text: bad }))).resolves
      .toMatchObject({ refusal: "unknown-command", detail: "draw.squarewall" });
  });
});

describe("⚠ the request that did not complete", () => {
  it("a throw is offline, never a crash", async () => {
    const boom: FetchLike = async () => {
      throw new Error("ENOTFOUND");
    };
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", boom)).resolves.toMatchObject({
      refusal: "offline",
    });
  });

  it("a server that never answers times out as offline", async () => {
    const hang: FetchLike = (_u, init) =>
      new Promise((_r, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", hang, 5)).resolves.toMatchObject({
      refusal: "offline",
    });
  });

  it("a body that will not parse as JSON is offline, not a throw", async () => {
    const bad: FetchLike = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("not json");
      },
    });
    await expect(askCloud(SPEC, PLACEHOLDER, "s", "q", bad)).resolves.toMatchObject({
      refusal: "offline",
    });
  });

  /**
   * ⚠ Shorter than the local row's two minutes, and the reason is the opposite
   * of arbitrary: a hosted model answers in seconds, so a drafter waiting two
   * minutes is waiting on a request that already failed silently.
   */
  it("the cloud timeout is shorter than the local one", async () => {
    const { ASK_TIMEOUT_MS } = await import("./localAsk");
    expect(CLOUD_ASK_TIMEOUT_MS).toBeLessThan(ASK_TIMEOUT_MS);
  });
});

describe("⚠⚠ the refusal vocabulary is declared, so a code cannot be added unlisted", () => {
  it("the declared list has no duplicates", () => {
    expect(new Set(ASK_REFUSALS).size).toBe(ASK_REFUSALS.length);
  });

  /**
   * ⚠⚠ **EVERY CODE THIS FILE'S SUBJECT CAN PRODUCE IS ON THE LIST**, gathered
   * from the cases above rather than copied off the type. *`STATUS_KINDS` is the
   * same device*: a set that must stay in step with something else needs one
   * place that enumerates it.
   *
   * ⛔ **It does NOT claim the reverse.** `unreachable` is produced only by the
   * local row and is absent here by design — a case asserting the list is
   * exactly what `cloudAsk` emits would be wrong, and this one says so rather
   * than quietly testing the smaller thing.
   */
  it("⚠ every code askCloud produces is declared — and NOT the other way round", async () => {
    const seen = new Set<string>();
    const note = (r: { ok: boolean }) => {
      if (!r.ok) seen.add((r as unknown as { refusal: string }).refusal);
    };
    note(await askCloud(SPEC, null, "s", "q", answering({})));
    for (const s of [401, 404, 400, 429, 500]) {
      note(await askCloud(SPEC, PLACEHOLDER, "s", "q", failing(s)));
    }
    note(await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ stop: "refusal" })));
    note(await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ stop: "cap", text: "{" })));
    note(await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({})));
    note(await askCloud(SPEC, PLACEHOLDER, "s", "q", answering({ text: "hello" })));
    note(
      await askCloud(SPEC, PLACEHOLDER, "s", "q", async () => {
        throw new Error("x");
      }),
    );
    for (const r of seen) expect(ASK_REFUSALS as readonly string[], r).toContain(r);
    // ⚠ A floor, so this cannot pass by producing nothing.
    expect(seen.size, "the sweep produced nothing — the instrument is broken").toBeGreaterThan(8);
    expect(seen.has("unreachable"), "askCloud must not borrow the local row's word").toBe(false);
  });
});
