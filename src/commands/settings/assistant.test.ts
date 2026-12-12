import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { ASSISTANT_PROVIDERS } from "../../assistant/providers";
import { clearAllKeys, onKeysChanged, setKey } from "../../assistant/keyStore";
import type { LocalDetection } from "../../assistant/localRunner";
import { assistantReport, statusMessage } from "./assistantCommand";

/**
 * ASSISTANT — what §7.3 can and cannot do, right now.
 *
 * ⚠⚠ **Not the panel, and the tests say so.** Nothing can propose yet, so a
 * panel would be a box reporting a feature. This reports the three facts that
 * ARE true today — is a local model running, is there a key, has this drawing
 * been approved — which is the *explains rather than fails* ruling on the surface
 * that already exists.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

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

beforeEach(() => {
  onKeysChanged(null);
  clearAllKeys();
});
afterEach(() => onKeysChanged(null));

describe("what it reports", () => {
  /** ⚠ `local` can be asked now; the three cloud rows cannot and say so. */
  it("the cloud rows are unbuilt and say so; local is not", async () => {
    for (const p of ASSISTANT_PROVIDERS) {
      const s = await assistantReport(p.id, "d1", async () => RUNNING);
      if (p.ask === null) expect(s.kind, p.id).toBe("not-built");
      else expect(s.kind, p.id).not.toBe("not-built");
    }
  });

  /** ⚠⚠ And with a runner up, the built row reports READY and names the model. */
  it("a running local model reports ready, naming it", async () => {
    const s = await assistantReport("local", "d1", async () => RUNNING);
    expect(s).toEqual({ kind: "ready", provider: "local", model: "llama3.2" });
  });

  /**
   * ⚠⚠ **The probe runs only for a provider that stays on the machine.**
   * Probing three localhost ports to describe a cloud provider is work nobody
   * asked for, and it would make an unrelated line take a second to appear.
   */
  it("does NOT probe for a cloud provider", async () => {
    let probed = 0;
    await assistantReport("claude", "d1", async () => {
      probed++;
      return null;
    });
    expect(probed).toBe(0);
  });

  it("probes for the local one", async () => {
    let probed = 0;
    await assistantReport("local", "d1", async () => {
      probed++;
      return null;
    });
    expect(probed).toBe(1);
  });

  /**
   * ⚠ A key held changes nothing while the row is unbuilt — not-built comes first.
   *
   * ⛔ **THIS NAMED `"claude"` AND BROKE THE DAY THAT ROW WAS BUILT**
   * (2026-09-19). The case is not about that provider: it needs *some* row that
   * takes a key and that Draft cannot talk to. **Chosen by those two properties
   * now**, so it survives the next row as well.
   */
  it("a stored key does not make an unbuilt provider ready", async () => {
    const unbuilt = ASSISTANT_PROVIDERS.find((p) => p.needsKey && p.ask === null);
    expect(unbuilt, "no keyed row is unbuilt — re-read this case").toBeDefined();
    // ⚠ A placeholder, not a credential: it is checked for being non-empty and
    // never sent anywhere, because the row it is set on has nothing to send it with.
    setKey(unbuilt!.id, "placeholder-not-a-key");
    const s = await assistantReport(unbuilt!.id, "d1", async () => null);
    expect(s.kind).toBe("not-built");
  });
});

describe("⚠ every status has a sentence, and no two share one", () => {
  it("each kind renders, and the two READY forms differ", () => {
    const said = [
      statusMessage({ kind: "not-built", provider: "claude" }),
      statusMessage({ kind: "no-local-runner" }),
      statusMessage({ kind: "local-empty", url: "http://127.0.0.1:11434" }),
      statusMessage({ kind: "needs-key", provider: "claude" }),
      statusMessage({ kind: "needs-consent", provider: "claude" }),
      statusMessage({ kind: "ready", provider: "claude", model: null }),
      statusMessage({ kind: "ready", provider: "local", model: "llama3.2" }),
    ];
    for (const s of said) expect(s.length).toBeGreaterThan(0);
    // ⚠⚠ Seven distinct sentences. A shared one would mean a status a drafter
    // cannot tell from another, which is the whole reason the union has members.
    expect(new Set(said).size).toBe(said.length);
  });

  /** ⚠ The two refusals that name a command must name one that EXISTS. */
  it("needsKey names AIKEY and needsConsent names AIACCESS, and both are registered", () => {
    expect(statusMessage({ kind: "needs-key", provider: "claude" })).toContain("AIKEY");
    expect(statusMessage({ kind: "needs-consent", provider: "claude" })).toContain("AIACCESS");
    expect(registry.resolve("aikey")).toBeDefined();
    expect(registry.resolve("aiaccess")).toBeDefined();
  });

  /** ⚠⚠ The two no-local-model states are different sentences, not one with a hole. */
  it("nothing-listening and nothing-pulled do not share a sentence", () => {
    expect(statusMessage({ kind: "no-local-runner" })).not.toBe(
      statusMessage({ kind: "local-empty", url: "http://127.0.0.1:11434" }),
    );
  });

  /** ⚠ And the empty one names the url, which is the actionable half. */
  it("the empty-runner sentence names which server", () => {
    expect(statusMessage({ kind: "local-empty", url: "http://127.0.0.1:1234" })).toContain("1234");
  });
});

describe("the command is reachable and says something", () => {
  /**
   * ⚠⚠ **No real localhost.** The command probes the local model ports for
   * real, so this block timed out on 2026-09-24 whenever LM Studio was running
   * on :1234 with a 27B model loaded: a test outcome decided by what else was on
   * the machine. Every probe now sees "nothing listening", which is what the
   * assertions below were written against.
   */
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed: no local model server in tests");
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("runs and reports a line per provider", async () => {
    const said: string[] = [];
    const session = new CommandSession(new Drawing("d1", "D1"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => said.push(text),
    });
    const def = registry.get("settings.assistant")!;
    expect(def).toBeDefined();
    await session.run(def);
    await settle();
    // ⚠ One per provider, plus the invocation echo.
    expect(said.length).toBeGreaterThanOrEqual(ASSISTANT_PROVIDERS.length);
  });

  /**
   * ⚠⚠ The consent sentence is about the DRAWING, so three cloud providers
   * would otherwise produce it three times — and a drafter reading it three
   * times learns nothing new while the repetition suggests three problems.
   */
  it("says an identical sentence once", async () => {
    const said: string[] = [];
    const session = new CommandSession(new Drawing("d1", "D1"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => said.push(text),
    });
    await session.run(registry.get("settings.assistant")!);
    await settle();
    expect(new Set(said).size).toBe(said.length);
  });

  it("is typeable as AI and as ASSISTANT", () => {
    expect(registry.resolve("ai")?.id).toBe("settings.assistant");
    expect(registry.resolve("assistant")?.id).toBe("settings.assistant");
  });
});
