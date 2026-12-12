import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";

const load = vi.fn<() => Promise<string | null>>();
const save = vi.fn<(json: string) => Promise<void>>();
vi.mock("../ipc/commands", () => ({
  secretsLoad: () => load(),
  secretsSave: (json: string) => save(json),
}));

const {
  clearAllKeys,
  clearKey,
  clearKeysPersistFailure,
  hasKey,
  keyFor,
  keysPersistFailed,
  loadKeys,
  onKeysChanged,
  providersWithKeys,
  serializeKeys,
  setKey,
  startKeyStore,
  writeKeysNow,
} = await import("./keyStore");

const K = "sk-not-a-real-key-000";
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  onKeysChanged(null);
  clearAllKeys();
  load.mockReset();
  save.mockReset();
  save.mockResolvedValue(undefined);
  clearKeysPersistFailure();
});

afterEach(() => onKeysChanged(null));

describe("holding a key", () => {
  it("stores one for a provider that takes one", () => {
    expect(setKey("claude", K)).toBe(true);
    expect(hasKey("claude")).toBe(true);
    expect(keyFor("claude")).toBe(K);
  });

  /** ⚠ Local takes no key — storing one would make it read as configured. */
  it("refuses a provider that does not take a key", () => {
    expect(setKey("local", K)).toBe(false);
    expect(hasKey("local")).toBe(false);
  });

  it("refuses an unknown provider", () => {
    expect(setKey("mistral" as "claude", K)).toBe(false);
  });

  /** ⚠⚠ An empty key stored is a provider that reads as configured and fails at the request. */
  it("refuses an EMPTY key", () => {
    expect(setKey("claude", "")).toBe(false);
    expect(hasKey("claude")).toBe(false);
  });

  it("clearing says whether there was one", () => {
    expect(clearKey("claude")).toBe(false);
    setKey("claude", K);
    expect(clearKey("claude")).toBe(true);
    expect(keyFor("claude")).toBeNull();
  });

  it("lists which providers hold one, and never the values", () => {
    setKey("claude", K);
    setKey("google", "g");
    expect(providersWithKeys()).toEqual(["claude", "google"]);
    expect(JSON.stringify(providersWithKeys())).not.toContain(K);
  });
});

describe("the file", () => {
  it("round-trips", () => {
    setKey("claude", K);
    const json = serializeKeys();
    clearAllKeys();
    expect(loadKeys(json)).toBe(1);
    expect(keyFor("claude")).toBe(K);
  });

  for (const [name, bad] of [
    ["absent", null],
    ["not JSON", "{"],
    ["an array", "[]"],
    ["missing its table", '{"schema":1}'],
  ] as const) {
    it(`holds nothing when the file is ${name}`, () => {
      setKey("claude", K);
      expect(loadKeys(bad)).toBe(0);
      expect(hasKey("claude")).toBe(false);
    });
  }

  /** ⚠ Through `setKey`, so a hand-edited file cannot get past the same refusals. */
  it("refuses an empty value and an unknown provider from the file", () => {
    expect(loadKeys('{"schema":1,"keys":{"claude":"","nobody":"x","local":"y"}}')).toBe(0);
    expect(providersWithKeys()).toEqual([]);
  });

  it("a load does NOT write back", async () => {
    load.mockResolvedValue("{ not json");
    await startKeyStore();
    await flush();
    expect(save).not.toHaveBeenCalled();
  });

  it("a change reaches the file", async () => {
    load.mockResolvedValue(null);
    await startKeyStore();
    save.mockClear();
    setKey("claude", K);
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("⚠ a failed write is remembered — a key that did not save must be re-entered", async () => {
    load.mockResolvedValue(null);
    await startKeyStore();
    save.mockRejectedValue(new Error("read-only"));
    await writeKeysNow();
    expect(keysPersistFailed()).toBe(true);
  });
});

/**
 * ⚠⚠ **THE ONE RULE ABOUT KEYS: DRAFT NEVER SHOWS ONE BACK.**
 *
 * `keyFor` is the only read, and it exists for a provider's own request. Every
 * other caller wants `hasKey`. **A store a drafter can write and nothing can
 * read out loud is the whole design**, and the way that stops being true is a
 * panel, an echo or a bridge verb reaching for the value because it is there.
 */
describe("⚠⚠ nothing outside assistant/ reads a key", () => {
  const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);

  function sources(dir: string, out: [string, string][] = []): [string, string][] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}${e.name}`;
      if (e.isDirectory()) sources(`${full}/`, out);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        out.push([full.slice(SRC.length), readFileSync(full, "utf8")]);
      }
    }
    return out;
  }

  it("the scan can read the tree", () => {
    expect(sources(SRC).map(([p]) => p)).toContain("assistant/keyStore.ts");
  });

  /**
   * ⚠⚠ **BY THE IMPORT, NOT BY THE CALL NAME.** The first version matched
   * `keyFor(` and accused `commands/settings/unitsCommand.ts`, **which has its
   * own local `keyFor(table, value)` that looks up a canonical keyword and has
   * nothing to do with secrets.** A guard keyed to a call NAME cannot tell two
   * functions apart; one keyed to where the symbol came FROM can.
   */
  const importsKeyFor = (text: string): boolean =>
    /import\s*\{[^}]*\bkeyFor\b[^}]*\}\s*from\s*["'][^"']*keyStore["']/.test(text);

  it("⚠ the import check can see a real import — proved on this file's own subject", () => {
    const store = sources(SRC).find(([p]) => p === "assistant/panelState.ts");
    expect(store).toBeDefined();
    // A synthetic line, so the matcher is exercised rather than assumed.
    expect(importsKeyFor('import { hasKey, keyFor } from "./keyStore";')).toBe(true);
    expect(importsKeyFor('function keyFor(t, v) { return ""; }')).toBe(false);
  });

  it("keyFor is imported nowhere outside assistant/", () => {
    const callers = sources(SRC)
      .filter(([p]) => !p.startsWith("assistant/"))
      .filter(([, text]) => importsKeyFor(text))
      .map(([p]) => p);
    expect(callers, "a key must never leave assistant/ — use hasKey").toEqual([]);
  });

  /** ⚠ And the command that ENTERS one does not read one. */
  it("AIKEY asks hasKey and never imports keyFor", () => {
    const cmd = sources(SRC).find(([p]) => p === "commands/settings/aiKeyCommand.ts");
    expect(cmd, "aiKeyCommand.ts moved — re-anchor this case").toBeDefined();
    expect(importsKeyFor(cmd![1])).toBe(false);
    expect(cmd![1]).toContain("hasKey");
  });
});
