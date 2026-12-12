import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";
import { clearAllKeys, setKey } from "./keyStore";
import { assistantStatus, defaultProvider } from "./panelState";
import { ASSISTANT_PROVIDERS, isBuilt } from "./providers";

/**
 * ⛔⛔ **BUILT IS NOT THE SAME AS REACHABLE, AND THIS FILE PINS THE GAP.**
 *
 * `claude` can be asked from 2026-09-19. **A drafter still cannot ask it**, and
 * the reason is three separate missing pieces that have nothing to do with the
 * provider's implementation:
 *
 *   1. **Consent cannot be granted.** `plan.md` 7.3 puts the approval inside the
 *      `.amdr`, because the confidentiality belongs to the DRAWING. The field
 *      does not exist, so `assistantReport` passes `drawingConsented: false`
 *      unconditionally and every cloud row is parked on `needs-consent` forever.
 *   2. **No provider can be chosen.** `defaultProvider()` returns the row that
 *      stays on the machine, and nothing — command or panel — offers a way to
 *      pick another. So the `ASSISTANT` command's ask path never reaches a cloud
 *      row even with a key and a consent.
 *   3. **No cost is shown.** The ruling: the panel shows a running cost per
 *      drawing. Nothing reads `pricing`; `claudeProvider.test.ts` pins that one.
 *
 * ⚠⚠ **EACH CASE HERE ASSERTS THE KNOWN-WRONG STATE AND IS MEANT TO GO RED.**
 * *Pin the defect so it tells you.* A green run means the gap is still open; a
 * red one means somebody closed a piece, and the case says which. **Delete the
 * case, do not weaken it.**
 *
 * ⚠ These are the three things that stand between `preview` and `shipped` for
 * the §7.3 panel, written where a test run can find them rather than only in a
 * report somebody has to remember reading.
 */

afterEach(() => clearAllKeys());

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

/** ⚠ Prove the instrument before trusting any negative below it. */
it("the scan can read the tree", () => {
  const seen = sources(SRC).map(([p]) => p);
  expect(seen).toContain("commands/settings/assistantCommand.ts");
  expect(seen).toContain("ui/panels/AssistantPanel.tsx");
});

describe("⛔ 1. the consent nothing can grant", () => {
  it("there IS a built row that would need consent — so the cases below are not vacuous", () => {
    const leaving = ASSISTANT_PROVIDERS.filter((p) => p.leavesTheMachine && isBuilt(p));
    expect(leaving.length, "no built row leaves the machine — this whole file is moot").
      toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **THE DEAD END, ASSERTED.** With a key held, the status a drafter is
   * shown is `needs-consent` — and there is nothing anywhere that turns
   * `drawingConsented` true. **`not-built` used to short-circuit before this
   * could matter; building the row moved the dead end one step later rather
   * than removing it.**
   */
  it("⛔ a built cloud row WITH a key is parked on needs-consent", () => {
    const row = ASSISTANT_PROVIDERS.find((p) => p.leavesTheMachine && isBuilt(p))!;
    setKey(row.id, "placeholder-not-a-credential");
    const status = assistantStatus({
      provider: row.id,
      local: null,
      hasKey: true,
      // ⚠ What `assistantReport` passes, unconditionally, today.
      drawingConsented: false,
    });
    expect(status.kind).toBe("needs-consent");
  });

  /**
   * ⛔⛔ **NOTHING IN THE APP EVER PASSES `true`.** This is the case that fails
   * the day the `.amdr` field lands, and it should: at that moment
   * `assistantReport`'s comment about being *"unreachable rather than wrong"*
   * stops being true and the parameter it already takes has to be used.
   */
  /**
   * ⚠⚠ **THE VALUE IS CAPTURED AND READ, NOT LOOKED PAST.** The first version
   * was `/drawingConsented:\s*(?!false)/` **and it matched the one site that
   * writes `false`** — `\s*` backtracks to zero width, so the lookahead was
   * applied to the SPACE. *Prove the instrument before trusting a negative*, and
   * this one would have reported the defect it exists to watch for as already
   * present. The two cases below prove it classifies both known sites.
   */
  const consentValues = (): [string, string][] => {
    const out: [string, string][] = [];
    for (const [path, text] of sources(SRC)) {
      for (const m of stripComments(text).matchAll(/drawingConsented\s*:\s*([A-Za-z0-9_.!]+)/g)) {
        out.push([path, m[1]!]);
      }
    }
    return out;
  };

  it("⚠ the scan finds both known sites and reads their values", () => {
    const found = consentValues().sort();
    expect(found).toEqual([
      ["assistant/panelState.ts", "boolean"],
      ["commands/settings/assistantCommand.ts", "false"],
    ]);
  });

  it("⛔ no source sets drawingConsented to anything but false", () => {
    // ⚠ `boolean` is the TYPE in `PanelInputs`, not a value. Everything else
    // must be the literal `false`.
    const setters = consentValues().filter(([, v]) => v !== "false" && v !== "boolean");
    expect(setters, "consent can now be granted — re-read assistantReport's comment").toEqual([]);
  });
});

describe("⛔ 2. the provider nothing can choose", () => {
  /**
   * ⛔⛔ **THE ASK PATH IS HARD-WIRED TO THE DEFAULT.** `ASSISTANT` echoes the
   * status of all four rows and then asks exactly one: `defaultProvider()`,
   * which is chosen by `leavesTheMachine` and is therefore never a cloud row.
   * **So a drafter with a key, a consent and a working cloud row still cannot
   * reach it.**
   */
  it("⛔ the default provider does not leave the machine, so the ask path never goes out", () => {
    const chosen = ASSISTANT_PROVIDERS.find((p) => p.id === defaultProvider())!;
    expect(chosen.leavesTheMachine, "a cloud row is now the default — check the consent gate").
      toBe(false);
  });

  /**
   * ⛔ **NOTHING OFFERS A CHOICE.** Measured by the absence of any caller that
   * asks a provider it did not get from `defaultProvider()`: the command has one
   * ask site and the panel has none.
   *
   * ⚠ **A STATED LIMIT: this reads for the CALL, not for a control.** A
   * selector that set a variable the command later read would not be seen here.
   * The case is a tripwire on the shape that exists today, not a proof that no
   * chooser can be built without tripping it.
   *
   * ⛔⛔ **THE FIRST VERSION MATCHED `.ask(` ALONE AND NAMED THREE FILES** —
   * `dimOverrideCommand.ts` and `pluginLoader.ts`, neither of which has anything
   * to do with a provider. *A guard keyed to a call NAME cannot tell two
   * functions apart.* **It is keyed to the IMPORT now**, which is the same
   * repair `keyStore.test.ts` records making for `keyFor`.
   */
  it("⛔ exactly one source asks a provider, and it asks the default", () => {
    const importsTable = (text: string): boolean =>
      /from\s*["'][^"']*assistant\/providers["']/.test(text);
    const askers = sources(SRC)
      .filter(([, text]) => importsTable(text) && /\.ask\(/.test(stripComments(text)))
      .map(([p]) => p);
    expect(askers, "a second ask site appeared — check which provider it asks").toEqual([
      "commands/settings/assistantCommand.ts",
    ]);
    const cmd = sources(SRC).find(([p]) => p === "commands/settings/assistantCommand.ts")!;
    expect(stripComments(cmd[1])).toContain("defaultProvider()");
  });

  /**
   * ⛔ And the panel is a keyboard for that command, so it inherits the same one.
   *
   * ⚠ Since 2026-10-31 it reaches the command through `askTheAssistant`, which
   * the command line's backtick prefix calls too — so the check is that the
   * panel calls it, and that IT runs `settings.assistant` and chooses nothing.
   */
  it("⛔ the panel has no provider control — it types into the same command", () => {
    const panel = sources(SRC).find(([p]) => p === "ui/panels/AssistantPanel.tsx")!;
    const text = stripComments(panel[1]);
    expect(text).toContain("askTheAssistant(");
    expect(text, "the panel gained a chooser — the consent gate is now reachable").not.toContain(
      "defaultProvider",
    );
    const door = sources(SRC).find(([p]) => p === "commands/askTheAssistant.ts");
    expect(door, "askTheAssistant.ts moved — re-anchor this case").toBeDefined();
    const doorText = stripComments(door![1]);
    expect(doorText).toContain('registry.get("settings.assistant")');
    expect(doorText, "the shared door gained a chooser").not.toContain("defaultProvider");
  });
});

/** ⚠ Line count is not needed here — only whether a MATCH survives. */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
