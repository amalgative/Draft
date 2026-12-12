import { describe, expect, it } from "vitest";
import { COMMAND_SOURCES, requestLiterals } from "./promptKeywords";
import { CATALOG, type StringKey } from "../i18n/catalog";

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

/**
 * **A prompt must not carry its own keyword list** — as a GATE over every
 * command, not one command at a time.
 *
 * `CommandSession.prompt` is `` `${req.prompt}${kw}: ` `` where `kw` is
 * ` [A/B/C]` built from `keywords`. A request that also writes the list into its
 * prompt text therefore renders it TWICE, and nothing about the code looks
 * wrong: both halves are correct on their own.
 *
 * **This is the third time and the fifth sweep.** Every drafting toggle read
 * `Ortho [ON/OFf] <OFF, Enter toggles> [ON/OFf]:` until a drafter looked at one;
 * `toggleCommands.test.ts` asserts the count for those. ARRAYEDIT then shipped
 * `[Columns/Rows/Spacing/Angle] … [Columns/Rows/Spacing/Angle]` from the day it
 * landed, and HATCHEDIT inherited it by being written in ARRAYEDIT's shape —
 * found by driving, not by any test. A trap written down is not a trap closed,
 * and a per-command assertion only ever closes the command it is in.
 *
 * ⚠ **This one IS a source sweep, deliberately**, against the project's own
 * "test the PROPERTY, not the spelling" rule. The property here *is* a property
 * of the source: whether a literal prompt string carries brackets while its own
 * request supplies `keywords`. Asserting it at runtime would mean driving every
 * command to every prompt it can reach, which is the whole suite and still would
 * not reach a branch no test enters. The failure this replaces was invisible to
 * 2600 passing tests.
 */

/**
 * ⚠ The source glob and the brace-balancing parser now live in
 * `promptKeywords.ts`, because the surface census needs the same two and **two
 * copies of a parser is how the snap-name lists drifted** (see
 * `snapCatalog.test.ts`). Only `promptText` is local — the census does not
 * need it.
 */
/**
 * The `prompt:` value of a request literal — as written, or THROUGH THE
 * CATALOGUE when it has been migrated to a key.
 *
 * ⚠⚠ **The i18n migration blinds a literal-reading sweep, silently.** Once a
 * prompt becomes `t("draw.foo")` there is no string here to inspect, so this
 * gate would have gone on passing while checking fewer and fewer files — and
 * its vacuity guard counts requests that carry `keywords:`, which stays high, so
 * **nothing would have said so.** `textPrompt.test.ts` hit the same thing and
 * was caught only because its guard counts the prompts themselves.
 *
 * Following the key keeps the gate's reach constant as the migration proceeds.
 */
function promptTexts(literal: string): string[] {
  const out: string[] = [];
  const after = /\bprompt:([\s\S]*?)(?:\n\s{0,10}\w+:|$)/.exec(literal)?.[1] ?? "";
  /**
   * ⚠⚠ **EVERY branch, because a TERNARY hid the third instance of the very
   * defect this file exists for.**
   *
   * QSELECT rendered its keyword list twice — *"…property? [A/B/C] [A/B/C] :"* —
   * and the gate read `prompt:` followed by a literal, so a prompt written as
   * `named ? \`…\` : \`…\`` was invisible. **Found by driving the app in French,
   * nine hours after this file was extended to follow `t()` keys.**
   *
   * ⚠ Reading the whole `prompt:` value and taking ALL its literals costs
   * nothing and closes the shape, rather than adding a third special case after
   * the literal and the key.
   */
  for (const m of after.matchAll(/`([^`]*)`|"([^"]*)"|'([^']*)'/g)) {
    out.push(m[1] ?? m[2] ?? m[3] ?? "");
  }
  for (const m of after.matchAll(/\bt(?:Plural)?\(\s*"([\w.]+)"/g)) {
    if (m[1] in CATALOG) out.push(CATALOG[m[1] as StringKey]);
  }
  return out;
}

describe("no prompt writes the keyword list the session already appends", () => {
  const offenders: string[] = [];
  let checked = 0;
  let withKeywords = 0;

  for (const [file, src] of Object.entries(COMMAND_SOURCES)) {
    if (file.endsWith(".test.ts")) continue;
    // ⚠⚠ COMMENTS STRIPPED, and broadening the matcher is what made it matter.
    // Reading only the first literal after `prompt:` could not reach a comment;
    // reading the whole value to catch a TERNARY reaches the explanation written
    // under it — and `attributeCommands.ts` explains this very trap in prose,
    // quoting `<Done> [Invisible/…/Done]`. The guard reported the file that
    // documents the rule. This repo has now paid for that twice.
    for (const text of requestLiterals(stripComments(src))) {
      checked++;
      if (!/\bkeywords:/.test(text)) continue;
      withKeywords++;
      for (const prompt of promptTexts(text)) {
      // ⚠ Interpolations are stripped FIRST. `${PRESET_LABELS[current]}` is an
      // index expression, not a keyword list, and two prompts were reported as
      // offenders on that alone — a sweep whose first run is half false
      // positives teaches everyone to skim its output.
        const literal = prompt.replace(/\$\{[^}]*\}/g, "");
      // A DEFAULT in angle brackets is the house style and stays. It is the
      // SQUARE brackets that duplicate what the session writes.
        if (/\[/.test(literal)) offenders.push(`${file}: ${prompt}`);
      }
    }
  }

  it("found the requests to check, or this sweep is vacuous", () => {
    // The guard every one of the other four gates has needed. A regex that
    // stopped matching — a renamed method, a reformatted call — would make the
    // case below pass for nothing at all.
    expect(checked, "no input requests matched — the sweep stopped seeing them").toBeGreaterThan(50);
    expect(withKeywords, "no request passes keywords — the filter is wrong").toBeGreaterThan(20);
  });

  it("has none", () => {
    expect(offenders).toEqual([]);
  });
});

/**
 * ⚠⚠ **THE FILES THAT MAY STILL HOLD AN INLINE PROMPT — an INVENTORY, not an
 * exemption list, and it can only ever SHRINK.**
 *
 * This replaces `MIGRATED_PROMPTS`, which listed the files that had been done.
 * That shape has the hole the title ratchet turned out to have and which only
 * finishing the titles made visible:
 *
 * > **A self-extending list is only self-extending along the axis it lists.**
 * > `MIGRATED_PROMPTS` guarded the files somebody remembered to add. A prompt in
 * > any of the other 104 files was invisible to it, and so was a **brand-new
 * > file** written next month in the old shape — the exact regression it existed
 * > to catch.
 *
 * Inverted, it cannot have that hole. Two assertions hold it exactly equal to
 * the set of unmigrated files:
 *
 * | | |
 * |---|---|
 * | every file with an inline prompt is **in** this list | a NEW file written in the old shape fails, and so does a migrated file that regresses |
 * | every file in this list **still has** one | a migrated file must be deleted from here, so the list cannot rot into a set of stale names nobody trusts |
 *
 * ⚠ So the number below is the honest remaining count for the two shapes above,
 * and it is checked rather than remembered. **87 files** on 2026-08-21. It went UP
 * from 83 to 92 when the argument shape was added — the number telling the truth
 * rather than the progress — and back to 87 as those files were actually done.
 *
 * ⚠ `~516` has been carried in the handoffs as the prompt total; this counts
 * `prompt:` with a string or template literal, in `src/commands/`, with comments
 * stripped. The difference is comments and the request objects that build their
 * prompt some other way — those are still owed, and are NOT in this number.
 */
/**
 * ⚠⚠ **BOTH SHAPES, and the second was added after the first let five "done"
 * files through.**
 *
 * The detector was `prompt:` followed by a string — mechanically exact, and
 * blind to a prompt passed as an ARGUMENT: `pickCurve(ctx, "Select the object
 * to break")`. BREAK and LENGTHEN were still asking in English after their file
 * had been removed from this list, **and driving the app in French is what said
 * so — not this test.**
 *
 * Measured when it was found: **34 prompt-shaped arguments in 15 files**,
 * including `filletCommands`' *"Select first object or"* — FILLET's main
 * prompts, in a file whose other prompts had been migrated.
 *
 * ⚠ The argument form is matched by SHAPE (a literal after `(` or `,` opening
 * with Select/Specify/Pick/Choose), which is a heuristic where the first is a
 * fact. It will miss a prompt phrased another way. **The list is therefore a
 * floor, not a ceiling** — which is the opposite of what the first version of
 * this comment claimed, and the reason that claim is gone.
 */
/**
 * ⚠⚠ **TWO shapes, and a THIRD that was tried and REVERTED.**
 *
 * 1. `prompt:` then a literal — the original, mechanically exact.
 * 2. a prompt-shaped ARGUMENT — `pickCurve(ctx, "Select the object to break")`.
 *    BREAK and LENGTHEN asked in English after their file was marked done, and
 *    driving the app found it.
 *
 * ⛔ **3. `prompt:` then a literal ANYWHERE in the value — attempted, reverted.**
 * A TERNARY hides a prompt from rule 1, which is how QSELECT kept two English
 * prompts while off this list. But finding it needs the VALUE, and a regex
 * cannot bound a value without parsing: a window from `prompt:` to the next
 * property swallows the code between, so `if (first.kind !== "point")` reads as
 * a literal. It reported eight migrated files on its first run.
 *
 * **A guard with false positives is worse than a narrow one** — it teaches
 * everyone to skim its output, which is the failure `promptKeywordSweep`'s own
 * header describes about its first version. So the ternary shape stays
 * UNCOVERED and stays written down: this list is a FLOOR, and driving the app
 * is what finds what it misses. That is not a gap waiting for a cleverer regex;
 * it is the reason the drive is part of the work.
 */
/**
 * ⚠⚠ **A FIFTH AND SIXTH SHAPE, found 2026-08-26 — and the first one was
 * invisible in a directory this file already called closed.**
 *
 * `promptTexts` above was deliberately widened to read the WHOLE `prompt:`
 * value and take every literal in it, because QSELECT wrote its keyword list
 * into a ternary. **That widening was never given to this function**, which
 * still required a quote IMMEDIATELY after `prompt:`. So
 *
 * ```ts
 * prompt: measure ? "Enter the distance between items" : "Enter the number of items <5>",
 * ```
 *
 * was an English prompt on NO inventory — six of them across five files,
 * including MOVE's second point and TRIM's fence, two of the most-used prompts
 * in the product. ⚠ Two detectors in one file, one fixed and one not, for as
 * long as the fix has existed.
 *
 * ## ⚠ Why these two rules are ANCHORED and not general
 *
 * A general widening was written first and **rejected before it landed**: read
 * the whole value and flag any prose literal, and it reported
 * `dimOverrideCommand` (whose translator is aliased `tr`, so its KEYS read as
 * prose), `renameCommand` and `layoutCommands` (whose keyword lists —
 * `"Layer/Textstyle/Dimstyle"` — are canonical by design), `filletCommands`
 * (whose `prompt: string` is a TYPE ANNOTATION), and `drawOrderCommand` (whose
 * `"Bring to front"` is an UNDO LABEL, canonical by the 2026-08-21 ruling).
 * **Five false positives, one of them demanding the translation of a string
 * that must never be translated.** That is the guard this suite already tried
 * and reverted once, and the note above it still says why: *a guard with false
 * positives is worse than a narrow one*.
 *
 * So both rules below are anchored at `prompt:` itself and cannot read past the
 * value. ⚠ **The control is `draw/spline.ts`**: it writes the same ternary with
 * BOTH branches keyed, and is correctly NOT flagged. The shape is not the
 * defect — a bare literal in it is.
 */
/**
 * ⚠⚠ **`Enter` joined the verb list on 2026-08-26, and a TEETH CHECK is what
 * exposed its absence.** Proving `commands/session.ts` could leave this list, I
 * put `"Enter the group name"` back as a literal and the detector said nothing —
 * because rule 2 knew only Select / Specify / Pick / Choose. **The check passed,
 * and the pass was a statement about the detector**, which is now the fifth time
 * that has happened in this repo.
 *
 * ⚠ Widened only after MEASURING the cost, because this suite reverted a third
 * prompt rule once for false positives and the note above still says why. A
 * bare `"Enter …"` literal as a call argument appears in **2 files, 3 times** —
 * `solidEditCommand.ts` and `macroCommand.ts`, both already on the list below.
 * **Zero false positives, zero churn, three real prompts newly visible.**
 */
const holdsAPrompt = (src: string): boolean =>
  /\bprompt:\s*["`]/.test(src) ||
  /[(,]\s*"(?:Select|Specify|Pick|Choose|Enter) [^"\\]{6,}"/.test(src) ||
  // `prompt: cond ? "…"` — the branch is the prompt a drafter reads.
  /\bprompt:\s*[A-Za-z_$][\w.$]*(?:\[[^\]]*\])?\s*\n?\s*\?\s*\n?\s*["`]/.test(src) ||
  // `flipPrompt("Automatic update checks", on)` — English through the builder.
  /\bflipPrompt\(\s*["`]/.test(src);

/**
 * ⚠⚠ **`commands/layout` came off this list on 2026-08-26 — the first
 * directory ever to leave it.** All four of its files that held an inline
 * `prompt:` now key them, and this list is held EXACTLY equal to the computed
 * set from both sides, so their absence is a checked fact rather than a claim:
 * put any one of them back and the other case in this describe fails.
 */
/**
 * ⚠⚠ **`commands/annotate`'s six files came off on 2026-08-26**, the second
 * directory to leave this list entirely after `commands/layout`. Both are held
 * exactly equal to the computed set from both sides, so the absence is checked:
 * put one inline prompt back and the case below names the file.
 */
/**
 * ⚠⚠ **`commands/layer` came off on 2026-08-26 — and it is the FIRST directory
 * to leave BOTH inverted inventories.** `layout` and `annotate` each left this
 * one only; `layer`'s four files have no structural echo, so they left
 * `UNMIGRATED_ECHO_FILES` too. That makes it the first directory provably done
 * across all three reaches.
 */
/**
 * ✅✅ **EMPTY as of 2026-09-08 — every inline prompt in `commands/` is keyed.**
 *
 * The last three left together, and they were found by DRIVING rather than by
 * this sweep: a sphere drawn in a French build answered *"Indiquez le centre"*
 * and then *"Specify radius"*. `getBaseRadius` built its sentence as
 * ``Specify ${[qualifier, "radius"].filter(Boolean).join(" ")}``, so CYLINDER,
 * CONE and SPHERE had prompted in English in every language since they were
 * written.
 *
 * ⚠⚠ **This inventory could not see them, and neither could the other two.**
 * The census reads string LITERALS and that sentence existed only at run time;
 * the echo inventory reads the CALL's first token and a prompt is not an echo.
 * A sentence ASSEMBLED FROM FRAGMENTS is the shape all three are blind to —
 * the same one `importFormats.ts` was caught in with `Imported ${n} entities`.
 *
 * ⚠ `promptsAreKeyed.test.ts` is the guard that CAN see it, and it is at zero.
 * ⛔ **An empty list here is not the end of the question**: this one is exact
 * about the files it knows how to read, and the defect that emptied it was
 * invisible to it throughout.
 */
const UNMIGRATED_PROMPT_FILES: readonly string[] = [];

describe("⚠⚠ the inline-prompt inventory is exact, and only shrinks", () => {
  const withInlinePrompt = () =>
    Object.entries(COMMAND_SOURCES)
      .filter(([f]) => !f.endsWith(".test.ts"))
      .filter(([, src]) => holdsAPrompt(stripComments(src)))
      .map(([f]) => `commands/${f.replace(/^\.\//, "")}`)
      .sort();

  /**
   * ⚠⚠ **THE VACUITY CHECK NOW ASKS THE DETECTOR, NOT THE LIST — 2026-08-27.**
   *
   * It used to be a floor under the number of files still holding an inline
   * prompt: 50 → 30 → 15 → 8 → 4, lowered five times, once per directory
   * finished. That is a guard crossed by SUCCESS. It reached 4 with 4 files
   * left, and the batch before this one wrote down that the next step had to be
   * this one rather than a sixth lowering.
   *
   * **A floor under remaining work cannot survive the work finishing.** What the
   * case is actually for is proving `holdsAPrompt` still SEES an inline prompt —
   * so it is fed one, and a keyed one, and asked to tell them apart. That holds
   * at four files and at zero.
   *
   * ⚠ Every shape below is one this detector was extended to catch after it
   * missed a real prompt. They are regression cases, not illustrations: the
   * ternary is the QSELECT defect found by driving, and `flipPrompt` is the
   * builder that carried English past the sweep for a day.
   */
  it("⚠⚠ the DETECTOR still sees an inline prompt, and still tells a keyed one apart", () => {
    expect(holdsAPrompt('{ prompt: "Specify the lower-left corner" }')).toBe(true);
    expect(holdsAPrompt("{ prompt: `Grid spacing <${current}>` }")).toBe(true);
    expect(holdsAPrompt('{ prompt: names.length ? "Some saved" : "None yet" }')).toBe(true);
    expect(holdsAPrompt('flipPrompt("Automatic update checks", on)')).toBe(true);
    expect(holdsAPrompt('ctx.getPoint({ prompt: "Select objects to trim" })')).toBe(true);

    // ⚠ And it must NOT fire on a migrated one, or every file would be listed
    // for ever and the inventory would say nothing.
    expect(holdsAPrompt('{ prompt: t("limits.prompt.lowerLeft") }')).toBe(false);
    expect(holdsAPrompt('{ prompt: tPlural("commandLine.prompt.lines", n) }')).toBe(false);
    expect(holdsAPrompt('{ prompt: t(WHICH_PROMPT[res.keyword]) }')).toBe(false);
  });

  it("⚠⚠ every file holding an inline prompt is listed — a NEW one fails here", () => {
    const listed = new Set<string>(UNMIGRATED_PROMPT_FILES);
    const strays = withInlinePrompt().filter((f) => !listed.has(f));
    expect(
      strays,
      "these hold an inline prompt and are not in the inventory — migrate them, or add them",
    ).toEqual([]);
  });

  it("⚠ and every listed file still has one, so the list cannot rot", () => {
    const actual = new Set(withInlinePrompt());
    const stale = UNMIGRATED_PROMPT_FILES.filter((f) => !actual.has(f));
    expect(stale, "these are migrated — delete them from the inventory").toEqual([]);
  });
});
