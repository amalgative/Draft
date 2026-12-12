import { describe, expect, it } from "vitest";
import { ASSISTANT_PROVIDERS, type ProviderId } from "./providers";
import type { LocalDetection } from "./localRunner";
import { STATUS_KINDS, assistantStatus, defaultProvider, type PanelInputs } from "./panelState";

/**
 * What the panel is able to SAY, decided here so the component decides nothing.
 *
 * ⚠ Most cases below build a provider by hand. **That is deliberate: the
 * ordering rules have to be gated BEFORE the row lands, or they get settled by
 * whatever the code happens to do.**
 *
 * ⚠⚠ **This paragraph read "every row is `built: false` today" and was already
 * wrong when `local` landed** — *headings and counting words rot, and nobody
 * re-checks them.* Measured 2026-09-19: two of four rows are built.
 */
const RUNNING: LocalDetection = {
  endpoint: {
    name: "Ollama",
    base: "http://127.0.0.1:11434",
    probe: "/api/tags",
    dialect: "ollama",
    chat: "/api/chat",
    docs: "https://ollama.com/download",
    pull: "ollama pull llama3.2",
    knownOn: "2026-09-06",
  },
  models: ["llama3.2"],
};
const EMPTY: LocalDetection = { ...RUNNING, models: [] };

const inputs = (over: Partial<PanelInputs> = {}): PanelInputs => ({
  provider: "local",
  local: null,
  hasKey: false,
  drawingConsented: false,
  ...over,
});

/**
 * The table is the real one; only `ask` is forced.
 *
 * ⚠⚠ **`built` was a boolean and is now DERIVED from `ask`**, so forcing it
 * means giving a row something to call. **That is stricter: a row cannot be made
 * to read as built without an implementation to point at**, which is exactly
 * the lie the old flag allowed.
 */
const STUB = async () => ({ ok: false, refusal: "unreachable", detail: null }) as const;

/**
 * A row that is genuinely unbuilt, **chosen by its `ask` rather than by name.**
 *
 * ⛔⛔ **FOUR CASES HERE NAMED `"claude"` AND BROKE THE DAY IT WAS BUILT**
 * (2026-09-19). None of them was about that provider: each needed *some* row
 * Draft cannot talk to, to drive the `not-built` ordering. **A fixture pinned to
 * a name is pinned to a roadmap** — the same finding `providers.test.ts` records
 * one file over about deciding consent by comparing an id to `"local"`.
 *
 * ⚠ Read at module load, BEFORE any `withBuilt` has moved an `ask`.
 */
const UNBUILT_ROW = ASSISTANT_PROVIDERS.find((p) => p.ask === null);

/**
 * ⚠⚠ **A CASE, not a `!`.** When the last row is built this goes red and says
 * what happened, rather than every case below it failing on an undefined. **And
 * it will be real news**: `not-built` would become a member of `STATUS_KINDS`
 * that nothing can produce, which is the exact thing the census at the bottom of
 * this file exists to catch.
 */
it("⚠ there is still a row Draft cannot talk to, which four cases below need", () => {
  expect(UNBUILT_ROW, "every provider is built — re-read the not-built cases").toBeDefined();
});

const UNBUILT = (): ProviderId => UNBUILT_ROW!.id;

function withBuilt<T>(ids: ProviderId[], run: () => T): T {
  const saved = ASSISTANT_PROVIDERS.map((p) => p.ask);
  ASSISTANT_PROVIDERS.forEach((p) => {
    (p as { ask: unknown }).ask = ids.includes(p.id) ? STUB : null;
  });
  try {
    return run();
  } finally {
    ASSISTANT_PROVIDERS.forEach((p, i) => {
      (p as { ask: unknown }).ask = saved[i]!;
    });
  }
}

describe("⚠⚠ not-built is checked FIRST, and that order is the design", () => {
  /**
   * ⚠⚠ Driven on a row that is genuinely unbuilt AND has no key, so BOTH
   * refusals apply and the order decides which is said. **`needs-key` would
   * send a drafter to `AIKEY` for a provider Draft cannot talk to** — the same
   * wasted errand as the install advice, one provider along.
   */
  it("an unbuilt provider says so rather than sending the drafter shopping", () => {
    expect(assistantStatus(inputs({ provider: UNBUILT(), hasKey: false }))).toEqual({
      kind: "not-built",
      provider: UNBUILT(),
    });
  });

  /** ⚠ And with a key in hand it is STILL not-built, so the order is not luck. */
  it("a key does not unmask the not-built state", () => {
    expect(assistantStatus(inputs({ provider: UNBUILT(), hasKey: true })).kind).toBe("not-built");
  });

  /** ⚠ Reads the table rather than counting it, so it cannot go stale. */
  it("an unbuilt row says not-built, and a built one does not", () => {
    for (const p of ASSISTANT_PROVIDERS) {
      const kind = assistantStatus(inputs({ provider: p.id })).kind;
      if (p.ask === null) expect(kind, p.id).toBe("not-built");
      else expect(kind, p.id).not.toBe("not-built");
    }
  });

  /** ⚠ A stale selection in a settings file must not take the panel down. */
  it("an unknown provider id is unbuilt, not a crash", () => {
    expect(assistantStatus(inputs({ provider: "mistral" as ProviderId })).kind).toBe("not-built");
  });
});

describe("once a provider is built", () => {
  it("⚠⚠ a running runner with a model is READY, and names it", () => {
    withBuilt(["local"], () => {
      expect(assistantStatus(inputs({ local: RUNNING }))).toEqual({
        kind: "ready",
        provider: "local",
        model: "llama3.2",
      });
    });
  });

  it("nothing listening is no-local-runner", () => {
    withBuilt(["local"], () => {
      expect(assistantStatus(inputs({ local: null })).kind).toBe("no-local-runner");
    });
  });

  /**
   * ⚠⚠ **The second drafter.** A server running with nothing pulled, told to
   * INSTALL one, concludes the panel cannot see their machine — and discounts
   * everything it says afterwards.
   */
  it("a server with no models is a DIFFERENT state, and names the url", () => {
    withBuilt(["local"], () => {
      expect(assistantStatus(inputs({ local: EMPTY }))).toEqual({
        kind: "local-empty",
        url: "http://127.0.0.1:11434",
      });
    });
  });

  it("⚠ a cloud provider with no key asks for the key, before anything else", () => {
    withBuilt(["claude"], () => {
      expect(assistantStatus(inputs({ provider: "claude", hasKey: false })).kind).toBe("needs-key");
    });
  });

  it("⚠ with a key but no drawing consent, it asks for consent", () => {
    withBuilt(["claude"], () => {
      expect(
        assistantStatus(inputs({ provider: "claude", hasKey: true, drawingConsented: false })).kind,
      ).toBe("needs-consent");
    });
  });

  it("with both, it is ready", () => {
    withBuilt(["claude"], () => {
      expect(
        assistantStatus(inputs({ provider: "claude", hasKey: true, drawingConsented: true })),
      ).toEqual({ kind: "ready", provider: "claude", model: null });
    });
  });

  /** ⚠⚠ A local provider is never asked for consent — there is nothing to consent to. */
  it("the local provider is ready WITHOUT drawing consent", () => {
    withBuilt(["local"], () => {
      const s = assistantStatus(inputs({ local: RUNNING, drawingConsented: false }));
      expect(s.kind).toBe("ready");
    });
  });
});

describe("⚠ the default provider is chosen by capability", () => {
  /**
   * ⚠⚠ **It takes no argument, and that is a CORRECTION.** The first version
   * returned local only when a runner was up with a model and fell back to the
   * first row otherwise — **the same row.** A mutant removing the models check
   * survived, because the fixture could not distinguish the branch from the
   * fallback. The branch was deleted rather than the test strengthened:
   * `assistantStatus` already tells running from empty from absent.
   */
  it("is the row that stays on this machine", () => {
    const chosen = ASSISTANT_PROVIDERS.find((p) => p.id === defaultProvider())!;
    expect(chosen.leavesTheMachine).toBe(false);
    expect(chosen.needsKey).toBe(false);
  });

  /** ⚠ By capability, so a second local runner added later is picked up. */
  it("does not depend on the row's NAME", () => {
    const byName = ASSISTANT_PROVIDERS.filter((p) => !p.leavesTheMachine);
    expect(byName.length).toBeGreaterThan(0);
    expect(byName.map((p) => p.id)).toContain(defaultProvider());
  });
});

describe("⚠⚠ every status kind is reachable, so none is a string nobody sees", () => {
  it("the declared list matches the ones this file can produce", () => {
    const produced = new Set<string>();
    const add = (s: { kind: string }) => produced.add(s.kind);
    // ⚠ A genuinely unbuilt row, not a forced one.
    add(assistantStatus(inputs({ provider: UNBUILT() })));
    withBuilt(["local"], () => {
      add(assistantStatus(inputs({ local: null })));
      add(assistantStatus(inputs({ local: EMPTY })));
      add(assistantStatus(inputs({ local: RUNNING })));
    });
    withBuilt(["claude"], () => {
      add(assistantStatus(inputs({ provider: "claude" })));
      add(assistantStatus(inputs({ provider: "claude", hasKey: true })));
    });
    expect([...produced].sort()).toEqual([...STATUS_KINDS].sort());
  });
});
