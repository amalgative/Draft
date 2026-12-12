import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import { registry } from "./registry";
import { COMMAND_SOURCES, requestLiterals, keywordsIn } from "./promptKeywords";
import { CATALOG } from "../i18n/catalog";
import { useSettingsStore } from "../state/settingsStore";

/**
 * ⚠⚠ **THE BEHAVIOUR-CHANGE GUARD for giving sixteen prompts a real `keywords:`
 * array.**
 *
 * Those prompts wrote their own `[Yes/No]` bracket list into the sentence, so
 * `promptKeywords.ts` — which reads literal `keywords:` arrays — could not see
 * them, and `release.mjs` would have allowed a PATCH release renaming ARRAY's
 * `Divide`. Fifteen of the sixteen now declare their words. **Declaring them
 * changes how the answer ARRIVES**: a matched word comes back as
 * `kind: "keyword"` rather than `kind: "string"`, and a command reading only
 * `.value` would drop it on the floor.
 *
 * ⚠ **The drafter must not be able to tell.** Every abbreviation the old
 * `validate` regex accepted has to route exactly where it did.
 *
 * ## How this asserts it, and why not by replicating the dispatch
 *
 * Each case answers a real command's real prompt TWICE — once with the
 * abbreviation, once with the canonical word — and asserts the two runs are
 * indistinguishable. **Nothing here re-implements a command's branch logic**: a
 * test that re-derived "c means Cell" would borrow the very terms it is checking
 * and would agree with a wrong implementation. The oracle is the command's own
 * behaviour under the full word.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

interface Run {
  prompts: string[];
  echoes: string[];
}

function harness() {
  const drawing = new Drawing("kw", "KW");
  const seen: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    /**
     * ⚠ The `input` echo is EXCLUDED. It is the drafter's own keystrokes played
     * back, so it differs between the two runs by construction — comparing it
     * would fail every case for the one reason that is not a defect. Everything
     * the command SAYS is compared.
     */
    onEcho: (text, kind) => {
      if (kind !== "input") seen.push(`${kind}:${text}`);
    },
  });
  return { drawing, session, seen };
}

/**
 * Drive a command, answering `lines` in order, and record what it asked and said.
 *
 * ⚠⚠ **The drafting store is SNAPSHOTTED and restored around every run**, and
 * without it this comparison lied. Several of these commands both READ their
 * prompt's default from that store and WRITE to it — ISOPLANE shows
 * `<{default}>` as either `Left` or the cycle word depending on whether
 * isometric mode is already on. So the first run of a pair turned it on and the
 * second was asked a differently-worded question, and the A/B reported a routing
 * difference that was really a shared singleton. **A module-level store makes
 * two runs of the same command not the same experiment.**
 */
async function drive(id: string, lines: readonly string[]): Promise<Run> {
  const before = { ...useSettingsStore.getState().drafting };
  const { session, seen } = harness();
  const prompts: string[] = [];
  const running = session.run(registry.get(id)!);
  await settle();
  for (const l of lines) {
    const p = session.pendingPrompt;
    if (p) prompts.push(`${p.kind}:${p.prompt}`);
    session.submitText(l);
    await settle();
  }
  const last = session.pendingPrompt;
  if (last) prompts.push(`${last.kind}:${last.prompt}`);
  session.cancel();
  await settle();
  await running.catch(() => {});
  useSettingsStore.setState({ drafting: before });
  return { prompts, echoes: seen };
}

/**
 * ⚠ The A/B. `abbrev` and `full` are answered at the same point in the same
 * command, and everything the command then asks or says must match.
 */
function equivalent(id: string, before: readonly string[], abbrev: string, full: string) {
  it(`${id}: "${abbrev}" routes exactly where "${full}" does`, async () => {
    const a = await drive(id, [...before, abbrev]);
    const b = await drive(id, [...before, full]);
    // ⚠ Anti-vacuity: a command that refused at `before` would make both runs
    // identically empty and the comparison meaningless.
    expect(b.prompts.length, `"${full}" never reached a prompt — the setup is wrong`).toBeGreaterThan(
      before.length,
    );
    expect(a.prompts).toEqual(b.prompts);
    expect(a.echoes).toEqual(b.echoes);
  });
}

describe("⚠⚠ every abbreviation still routes where it did", () => {
  // UCSICON — [ON/OFf]. `of` is the published shortcut and must not become ON.
  equivalent("view.ucsicon", [], "of", "OFf");
  equivalent("view.ucsicon", [], "on", "ON");

  // ISOPLANE — [Left/Top/Right/Off]. `o` must still mean Off, not Left.
  equivalent("settings.isoplane", [], "l", "Left");
  equivalent("settings.isoplane", [], "t", "Top");
  equivalent("settings.isoplane", [], "r", "Right");
  equivalent("settings.isoplane", [], "o", "Off");
});

/**
 * ⚠⚠ **THE STRUCTURAL HALF, which covers every prompt rather than the ones a
 * test happens to drive.**
 *
 * The defect that declaring keywords creates is exact and mechanical: a request
 * that offers `keywords:` can resolve to `kind: "keyword"`, and a caller
 * guarding `if (res.kind !== "string") return` throws that answer away — the
 * command exits as though the drafter had cancelled, silently, on the words it
 * just offered them.
 *
 * ⚠ This is the shape, not the wording: it finds the guard by POSITION relative
 * to the request rather than by any command's name, so a sixteenth prompt gets
 * it for free.
 *
 * ⚠ **What it cannot see:** a guard written more than a few lines below the
 * request, one spelled `=== "cancelled"` inverted some other way, or a request
 * whose result is destructured. It catches the shape that actually occurs.
 */
describe("⚠⚠ a prompt that offers keywords must not discard them", () => {
  const offenders: string[] = [];
  let withKeywords = 0;
  for (const [path, src] of Object.entries(COMMAND_SOURCES) as [string, string][]) {
    for (const lit of requestLiterals(src)) {
      if (!keywordsIn(lit).length) continue;
      withKeywords++;
      const at = src.indexOf(lit);
      if (at < 0) continue;
      // The 240 characters after the request literal — where its result is read.
      const after = src.slice(at + lit.length, at + lit.length + 240);
      const guard = after.search(/\.kind\s*!==\s*"string"/);
      if (guard < 0) continue;
      /**
       * ⚠⚠ **The ORDER matters, and the first version of this ignored it.** It
       * flagged `snapColorCommand.ts` and `resolveConflicts.ts`, both of which
       * are correct: they answer the keyword branch FIRST and then use
       * `!== "string"` as the guard for what genuinely remains. Flagging on the
       * presence of the guard rather than on nothing having handled a keyword
       * before it made a right implementation look like the defect — a detector
       * reading the wrong half of the shape, which is indistinguishable from one
       * that works until it fires.
       */
      // ⚠ BEFORE the guard (`if (x.kind === "keyword") …` handled first) OR
      // WITHIN the same condition (`!== "string" && !== "keyword"`, which
      // `resolveConflicts.ts` writes and which the prefix-only check missed).
      const handled =
        /"keyword"/.test(after.slice(0, guard)) || /"keyword"/.test(after.slice(guard, guard + 80));
      if (handled) continue;
      offenders.push(path.replace("./", ""));
    }
  }

  it("reads real requests, so the check below cannot pass vacuously", () => {
    // If `requestLiterals` or `keywordsIn` stopped matching, "no offenders" would
    // be true of an empty sweep.
    expect(withKeywords, "no keyword-bearing requests were found at all").toBeGreaterThan(60);
  });

  it("⚠ no keyword-bearing request is read with a string-only guard", () => {
    expect(
      [...new Set(offenders)].sort(),
      "these offer keywords and then throw a keyword answer away as if cancelled",
    ).toEqual([]);
  });
});

/**
 * ⚠ And the sentence must not carry the list as well, or the command line prints
 * it twice — `prompt.line.keywords` already renders `[…]`.
 */
describe("⚠ a prompt that offers keywords does not also write them into its text", () => {
  it("no request declares keywords AND a bracket list in its string", () => {
    const doubled: string[] = [];
    for (const [path, src] of Object.entries(COMMAND_SOURCES) as [string, string][]) {
      for (const lit of requestLiterals(src)) {
        if (!keywordsIn(lit).length) continue;
        const m = /\bprompt:\s*t(?:Plural)?\(\s*"([^"]+)"/.exec(lit);
        if (!m) continue;
        const text = (CATALOG as Record<string, string>)[m[1]];
        if (text && /\[[^\]]*\/[^\]]*\]/.test(text)) doubled.push(`${path.replace("./", "")} ${m[1]}`);
      }
    }
    expect(doubled, "the command line would render the list twice").toEqual([]);
  });
});
