import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";
import { askIoFor } from "./askIo";
import { clearAllKeys, keyFor, setKey } from "./keyStore";
import { ASSISTANT_PROVIDERS, providerById, type ProviderId } from "./providers";
import type { FetchLike } from "./localRunner";

/**
 * The key reaching the request, which for two weeks it did not.
 *
 * ⛔⛔ **MEASURED 2026-09-19: `commands/settings/assistantCommand.ts` WAS THE
 * ONLY PLACE IN THE APP THAT BUILT AN `AskIo`, AND IT WROTE `key: null`.**
 * `AIKEY` stored a key, `keyStore` held it, `hasKey` reported it and the panel
 * said so — and the value reached no request. *A producer is not a consumer.*
 *
 * ⚠⚠ **IT WAS INVISIBLE BECAUSE NO ROW THAT WANTED A KEY WAS BUILT.** The line
 * was correct-looking and unreachable, and the day a cloud row landed it would
 * have produced `bad-key` against a key the drafter had entered correctly —
 * **a refusal naming the one thing that was right.**
 *
 * ⚠ No credential appears in this file. `PLACEHOLDER` is a made-up string.
 */

const PLACEHOLDER = "placeholder-not-a-credential";
const nullFetch: FetchLike = async () => ({ ok: false, status: 0, json: async () => null });
const env = { runner: null, model: null, fetch: nullFetch };

afterEach(() => clearAllKeys());

describe("⚠⚠ a provider that needs a key is handed the key", () => {
  it("the stored key reaches the io", () => {
    const keyed = ASSISTANT_PROVIDERS.find((p) => p.needsKey)!;
    setKey(keyed.id, PLACEHOLDER);
    expect(askIoFor(keyed.id, env).key).toBe(PLACEHOLDER);
  });

  it("a provider with no key stored gets null, not an empty string", () => {
    const keyed = ASSISTANT_PROVIDERS.find((p) => p.needsKey)!;
    // ⚠ `null` and `""` are the same to `askCloud`, which refuses both as
    // `no-key`. They are NOT the same to a reader, and `null` is the honest one.
    expect(askIoFor(keyed.id, env).key).toBeNull();
  });

  it("the rest of the io is passed through unchanged", () => {
    const io = askIoFor("local", { runner: null, model: "llama3.2", fetch: nullFetch });
    expect(io.model).toBe("llama3.2");
    expect(io.runner).toBeNull();
    expect(io.fetch).toBe(nullFetch);
  });
});

describe("⚠⚠ a provider that takes no key is handed no key", () => {
  /**
   * ⚠ `setKey` already refuses a provider whose `needsKey` is false, so through
   * the ordinary door the store cannot hold one for `local` at all. **That makes
   * the case below vacuous through that door**, which is why it is asserted here
   * and then defeated deliberately in the next one.
   */
  it("the store itself refuses a key for a provider that takes none", () => {
    expect(setKey("local", PLACEHOLDER)).toBe(false);
    expect(keyFor("local")).toBeNull();
    expect(askIoFor("local", env).key).toBeNull();
  });

  /**
   * ⚠⚠ **THE CASE WITH TEETH, and it needed the row flipped to get them.** With
   * `setKey` refusing, *"local gets no key"* holds because the store is empty —
   * **so a mutant deleting the `needsKey` check survives.** Here the row is made
   * keyed just long enough to put a value in the store, then set back: the store
   * holds a key for `local` and `askIoFor` must still hand over `null`.
   *
   * ⚠ The hazard this stands for is real rather than theoretical: `secrets.json`
   * is a plain file a drafter can edit, and *a rule enforced only where Draft
   * writes is a rule about Draft's writes.* **A credential on a request to
   * `127.0.0.1` is a credential sent to whatever is listening on that port.**
   */
  it("⚠⚠ a key in the store for a keyless provider is STILL not sent", () => {
    const local = providerById("local")! as { needsKey: boolean };
    local.needsKey = true;
    try {
      expect(setKey("local", PLACEHOLDER)).toBe(true);
    } finally {
      local.needsKey = false;
    }
    expect(keyFor("local"), "the fixture failed to plant a key — this case is vacuous").toBe(
      PLACEHOLDER,
    );
    expect(askIoFor("local", env).key, "a keyless provider was handed a key").toBeNull();
  });

  /** ⚠ A stale selection in a settings file must not take the feature down. */
  it("an unknown provider id gets no key and does not throw", () => {
    expect(askIoFor("mistral" as ProviderId, env).key).toBeNull();
  });
});

/**
 * ⚠⚠ **BY SOURCE, because the defect was a literal rather than a call.** The
 * old line type-checked, read plausibly, and was wrong; nothing a unit test
 * could call would have caught it, because the function it fed was `null`.
 */
describe("⚠⚠ nothing outside assistant/ writes a key field", () => {
  const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);

  function sources(dir: string, out: [string, string][] = []): [string, string][] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}${e.name}`;
      if (e.isDirectory()) sources(`${full}/`, out);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        out.push([full.slice(SRC.length), readFileSync(full, "utf8") as string]);
      }
    }
    return out;
  }

  /** ⚠ Prove the instrument before trusting a negative. */
  it("the scan can read the tree", () => {
    expect(sources(SRC).map(([p]) => p)).toContain("assistant/askIo.ts");
    expect(sources(SRC).map(([p]) => p)).toContain("commands/settings/assistantCommand.ts");
  });

  /**
   * ⚠⚠ **ANCHORED ON THE FILE THAT HAD THE DEFECT.** A general scan for
   * `key:` across `src/` would drown in keybindings, React `key` props and map
   * literals — *a guard keyed to a call name cannot tell two things apart.* This
   * asks a narrower and answerable question: **does the file that asks a
   * provider still decide the key for itself?**
   */
  it("⚠ ASSISTANT builds its io through askIoFor and writes no key of its own", () => {
    const cmd = sources(SRC).find(([p]) => p === "commands/settings/assistantCommand.ts");
    expect(cmd, "assistantCommand.ts moved — re-anchor this case").toBeDefined();
    const text = stripComments(cmd![1]);
    expect(text).toContain("askIoFor(");
    expect(text, "this file must not decide a key — askIoFor does").not.toMatch(/\bkey:/);
  });

  /**
   * ⚠ And the gate one file over still holds: the fix must not have been to
   * import `keyFor` here, which is the obvious repair and the forbidden one.
   */
  it("⚠ the fix did not import keyFor outside assistant/", () => {
    const outside = sources(SRC)
      .filter(([p]) => !p.startsWith("assistant/"))
      .filter(([, text]) =>
        /import\s*\{[^}]*\bkeyFor\b[^}]*\}\s*from\s*["'][^"']*keyStore["']/.test(text),
      )
      .map(([p]) => p);
    expect(outside).toEqual([]);
  });
});

/** ⚠ Line count is not needed here — only whether a MATCH survives. */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
