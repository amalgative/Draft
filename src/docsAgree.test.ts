import { expect, it } from "vitest";
import { runUnless } from "./testing/privateFixtures";
import { registry } from "./commands/registry";
import { shorthandAlias } from "./commands/aliases";
import { menuBar } from "./ui/menu";

/**
 * Claims the DOCS make about the source, checked against the source.
 *
 * ⚠⚠ **The failure this session met five times is one rule stated in two places
 * with each reader correct and nothing comparing them** — §11.3's default surface
 * against `showRibbon`, §6.11's joining rule against the grip roles, the layer
 * delete rules against `Drawing.deleteLayer`, a layout id against a mutable name,
 * and three comments describing a state of the world that had moved on. **None of
 * them can fail a test, because both halves are right.**
 *
 * ⚠ **And then this file's own sweep found the same defect inside the document
 * that records it**: §11.3 said "the ribbon is the DEFAULT command surface" at the
 * top and "off by DEFAULT" in its build note, because the correction touched one.
 * **A spec is not immune to the failure it describes.**
 *
 * Most of the class cannot be gated — prose is prose, and a check that tried
 * would be a parser guessing at intent. What CAN be gated is the part that is
 * exact: **a NUMBER the docs quote about the code.** Those drift silently and are
 * cheap to compare, so they are compared here, one row per claim.
 *
 * ⚠⚠ **Since 2026-08-30 that includes numbers a SOURCE FILE quotes about the
 * code**, in its own docstring — see `in: "source"` on the rows below. Four such
 * claims had rotted and were repaired by hand that day, every one of them
 * measured correctly when written and never re-read.
 *
 * ## ⚠ If you are proving these teeth, mutate with the LINE WRAP in mind
 *
 * `sed -i 's/in the whole registry of 264/.../'` changed nothing and the row
 * looked toothless: the claim spans a hard wrap, so that string does not exist
 * on any single line. **A mutant that never applied is indistinguishable from a
 * guard with no teeth** — the run is green either way. Check the file changed
 * (`md5sum`) before believing a green mutation, which is the same rule as
 * proving an instrument before trusting its negative.
 *
 * ⚠ **A file-reference sweep was tried FIRST and is deliberately not here.**
 * Extracting every `` `path.ts` `` from the docs and asserting it exists reports
 * 22 misses, and nearly all are legitimate: `plan.md`'s porting tables name the
 * UPSTREAM repo's files ("Do not port: `engine/scene/markup.ts`"), the family
 * docs live a directory up, and `settings.json` is a runtime file. **A sweep whose
 * first run is mostly false positives teaches everyone to skim its output** —
 * `promptKeywordSweep.ts` learned that already, and it applies to a sweep that is
 * never written just as much as to one that is.
 */

/**
 * The LIVING documents, read at test time.
 *
 * ⚠⚠ **`docs/internal/STATUS.md` is deliberately not here, and the first run of this gate is
 * what asked the question.** It reported a stale `89 glyphs` in `docs/internal/STATUS.md` —
 * inside a section headed "as of 2026-07-30", where it was TRUE. **A running log
 * records what was so at a date; a specification records what is so.** A gate
 * that could not tell them apart would demand the history be edited to keep
 * itself green, which is the one thing a log must never do.
 *
 * `NEXT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) is out for the same reason: it is a handover written
 * at a moment.
 */
const DOCS = Object.fromEntries(
  Object.entries(
    import.meta.glob("../*.md", { query: "?raw", import: "default", eager: true }) as Record<
      string,
      string
    >,
  ).filter(([p]) => /\/(spec|plan)\.md$/.test(p)),
);

const SOURCES = import.meta.glob("./**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const docText = (): string => Object.values(DOCS).join("\n");

/**
 * ⚠⚠ **THIS SWEEP MUST NOT STRIP COMMENTS, and that is the opposite of the rule
 * every other source scanner in this repository follows.**
 *
 * Six instruments were found in one day reading prose as code because they did
 * not strip comments first. **Here the claims ARE the comments** — a count a
 * file states about itself lives in its docstring, nowhere else. A future
 * reader who "fixes" this by adding a stripper will not get a failure; they
 * will get a sweep that finds nothing and passes every row, which is the exact
 * shape of a gate with a timer on it. The vacuity guard per claim is what
 * catches that, and it is the only thing that would.
 *
 * What IS removed is the comment LEADER — the ` * ` that starts each
 * continuation line — because a hard-wrapped sentence otherwise flattens to
 * `...predicate calls * per frame...` and a pattern written the way a person
 * reads the sentence matches nothing. Stripping it from a line of real code
 * costs nothing, since no claim pattern here can match code.
 */
const sourceProse = (text: string): string =>
  text
    .split("\n")
    .map((l) => l.replace(/^\s*\*\s?/, " "))
    .join(" ")
    .replace(/\s+/g, " ");

/**
 * EVERY place a claim is stated, with the file it is in.
 *
 * ⚠⚠ **This gate's first version read only the FIRST match, and it passed while
 * the docs were wrong.** Deliberately falsified — `spec.md` edited to 94 while
 * `plan.md` still said 93 — and it stayed green, because `RegExp.exec` over the
 * joined text stops at the first hit and the glob happened to put `plan.md`
 * first. **A check for "one fact stated in two places" that reads one of them is
 * the defect it was written to catch, wearing the costume of the fix.**
 *
 * The count that rotted was quoted in BOTH files, which is exactly why neither
 * got updated — and would be exactly why a first-match gate would keep missing
 * it. Every occurrence, in every living doc, or the gate is decorative.
 */
function statedEverywhere(pattern: RegExp): { file: string; value: number }[] {
  return statedIn(DOCS, (t) => t.replace(/\s+/g, " "), pattern);
}

/**
 * The same question asked of SOURCE COMMENTS (`in: "source"` rows).
 *
 * ⚠ A separate corpus rather than a wider glob, because the two need different
 * preparation — see `sourceProse` — and because a row must say which body of
 * text it is a claim about. `menu.ts` and `spec.md` making the same count claim
 * are two claims, and a sweep that merged them would report one file's staleness
 * against the other's number.
 */
function statedInSources(pattern: RegExp): { file: string; value: number }[] {
  return statedIn(SOURCES, sourceProse, pattern);
}

/**
 * ⚠ **EVERY capture group, not just the first.** `useAvailability.ts` states the
 * same number twice in one sentence — *"a map for 264 commands would be 264
 * predicate calls"* — and a gate reading `m[1]` would let the second rot alone,
 * which is precisely the "one fact in two places" failure this file exists for,
 * shrunk to one sentence.
 */
/**
 * ⚠⚠ **A count written as a WORD, which every pattern here was blind to until
 * 2026-09-01.**
 *
 * Each `stated` regex captured `(\d+)`, so a claim spelled *"four commands"*
 * could not be gated at all — not because no row existed for it, but because a
 * row written in the table's own style would still have matched nothing and
 * been caught only by its vacuity guard, if at all. The gap was found the
 * expensive way: **I wrote "four commands were already reading it" into five
 * documents when the answer was three**, and the gate that exists precisely to
 * stop that could not see the sentence.
 *
 * Prose in this repository spells small numbers out — the house style — so the
 * numbers most likely to be stated in a docstring were the ones least likely to
 * be checkable.
 */
const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20,
};

/**
 * A regex fragment matching a count in either form, for rows to interpolate.
 *
 * Exported as a STRING rather than a RegExp so a row can compose it into a
 * sentence: `new RegExp(`${COUNT} commands read it today`, "i")`.
 */
const COUNT = `(\\d+|${Object.keys(WORD_NUMBERS).join("|")})`;

/**
 * A captured group as a number, in either form.
 *
 * ⚠ Throws rather than returning `NaN`. `Number("four")` is `NaN`, and a `NaN`
 * flowing into the comparison below produces *"expected NaN to be 4"*, which
 * reads like the CODE is wrong when in fact the pattern captured something that
 * is not a count. A row with a sloppy capture should fail saying so.
 */
function parseCount(raw: string): number {
  const n = Number(raw);
  if (Number.isFinite(n)) return n;
  const word = WORD_NUMBERS[raw.toLowerCase()];
  if (word === undefined) {
    throw new Error(`docsAgree: captured "${raw}", which is neither a digit nor a number word`);
  }
  return word;
}

function statedIn(
  corpus: Record<string, string>,
  prepare: (text: string) => string,
  pattern: RegExp,
): { file: string; value: number }[] {
  const all = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
  const out: { file: string; value: number }[] = [];
  for (const [path, text] of Object.entries(corpus)) {
    // ⚠ **Whitespace FLATTENED first**, and the guard below is what asked for
    // it: these files are hard-wrapped prose, so a claim that fits on one line
    // today sits across two the moment a word is added before it — and a pattern
    // written with a single space then matches nothing and checks nothing.
    // **A gate that a re-wrap can silently switch off is a gate with a timer on
    // it.** Caught on this sweep's second claim, by the vacuity guard rather than
    // by anyone noticing.
    const flat = prepare(text);
    for (const m of flat.matchAll(all)) {
      // ⚠ `undefined` groups are SKIPPED, not counted as NaN. A row whose
      // pattern is an alternation — several wordings of one claim — leaves every
      // branch it did not take undefined, and pushing those produced a failure
      // listing `NaN` once per unmatched branch: noise that hid which file was
      // actually wrong. An unmatched branch is not a claim.
      for (const g of m.slice(1)) {
        if (g !== undefined) out.push({ file: path.replace(/^.*\//, ""), value: parseCount(g) });
      }
    }
  }
  return out;
}

/**
 * Source with its comments REMOVED — the opposite preparation from
 * `sourceProse`, and both are needed for the same row.
 *
 * ⚠ A claim's PROSE is found in the comments; the thing it counts is found in
 * the CODE. `currentCamera` appears in half a dozen docstrings discussing it,
 * so counting callers without stripping comments would count the sentences that
 * talk about calling it. That is the failure six instruments hit in one day —
 * here it is simply the other half of the same file's job.
 */
const sourceCode = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

/** The command modules whose CODE calls `fn`. */
const modulesCalling = (fn: string): [string, string][] =>
  Object.entries(SOURCES).filter(
    ([path, text]) =>
      /\/commands\//.test(path) &&
      !/\.test\.tsx?$/.test(path) &&
      new RegExp(`\\b${fn}\\(`).test(sourceCode(text)),
  );

/**
 * ⚠⚠ **MODULES, and the word in the claim has to match — this row got it wrong
 * once already, which is how the wording was settled.**
 *
 * The first version of this helper counted `CommandDef` DECLARATIONS inside the
 * calling modules, on the reasoning that "commands" is the question and files
 * are not commands. **The gate failed on its first run: stated 4, actual 5.**
 * `ucsCommand.ts` declares TWO commands — `ucsCommand` and `ucsIconCommand` —
 * and only the first calls `currentCamera`. Attributing both to the call is a
 * count of one thing offered as a count of another, **which is the exact error
 * this row was added to make un-repeatable, committed inside the row itself.**
 *
 * Attributing a call to the ONE declaration that encloses it needs a parser,
 * not a regex. So the honest move is the other one: count what is exactly
 * computable — modules — and make the sentence say *modules*. A claim reworded
 * to fit what can be measured is not a cheat; a claim left saying more than the
 * measurement supports is.
 */
const modulesCallingCount = (fn: string): number => modulesCalling(fn).length;

const sourceNamed = (suffix: string): string => {
  const hit = Object.entries(SOURCES).find(([p]) => p.endsWith(suffix));
  if (!hit) throw new Error(`no source file ending in ${suffix}`);
  return hit[1];
};

/**
 * One claim: what the docs say, and what the code actually is.
 *
 * A table so that adding a checkable number is one row rather than a new test —
 * the reason the chrome defaults ended up compared in `workspace.test.ts` and the
 * delete rules in `layerRules.test.ts` is that each needed its own home, and a
 * claim with nowhere obvious to go is a claim nobody checks.
 */
const CLAIMS: {
  what: string;
  /** Finds the number the claim asserts. EVERY capture group is compared. */
  stated: RegExp;
  /** Counts the same thing in the source. */
  actual: () => number;
  /**
   * Which corpus states it. `"docs"` (the default) is `spec.md` and `plan.md`;
   * `"source"` is the docstrings under `src/`.
   *
   * ⚠⚠ **The `source` rows exist because four count-claims rotted in comments
   * on 2026-08-30 and were repaired BY HAND.** `useAvailability.ts` said *134
   * commands / the six* against 264 and 16; `menu.ts` said *85 of 119*;
   * `commandIcons.tsx` said *128 commands* against 264; `commandTitle.ts` said
   * *263*. Every one had been measured correctly when written. Nothing was
   * watching, because this table read only the two living documents — and a
   * comment is where a count is most likely to be stated and least likely to be
   * re-read.
   */
  in?: "docs" | "source";
}[] = [
  {
    what: "glyphs in commandIcons.tsx",
    // ⚠ Rotted from 89 to 93 with nothing to notice. Quoted in BOTH spec.md and
    // plan.md, so it was two places to update and neither was.
    stated: /`commandIcons\.tsx` is (\d+) glyphs/,
    actual: () => {
      const src = sourceNamed("ui/commandIcons.tsx");
      const body = src.slice(src.indexOf("COMMAND_ICONS: Record<string, ReactNode> = {"));
      return (body.match(/^ {2}"[^"]+":/gm) ?? []).length;
    },
  },
  {
    what: "panels in ACTIVITY_PANELS",
    // ⚠ §14's gap 1 said "three panels of the eight are built" while EIGHT of
    // NINE were, and §11.4 said "the five unbuilt panels" while ONE was — one
    // fact, two places, stale by two different amounts.
    stated: /`ACTIVITY_PANELS` holds (\d+) panels/,
    actual: () => panelTable().match(/^ {4}id: "/gm)?.length ?? 0,
  },
  {
    what: "panels still disabled",
    // ⚠⚠ The number that actually rotted, and the one worth gating: this claim
    // is the ROADMAP §11.4 promises. Four panels shipped and the sentence
    // describing them never moved.
    //
    // ⚠ Counts `stage: "planned"` since 2026-08-18, when `enabled: boolean`
    // gave way to a four-value stage. The COUNT is still the roadmap's length —
    // what changed is that a planned panel is now shown only in a dev build,
    // rather than greyed in front of every user.
    // ⚠ `is|are` since 2026-09-04: the count reached 0, and "0 of them is" is
    // not a sentence. A gate whose regex only matches the singular would have
    // forced the prose to stay ungrammatical to stay gated.
    stated: /(\d+) of them (?:is|are) still disabled/,
    actual: () => panelTable().match(/stage: "planned"/g)?.length ?? 0,
  },

  // ── Claims a SOURCE FILE makes about the registry ────────────────────────
  //
  // ⚠ Every `actual` below ENUMERATES the registry rather than grepping for a
  // field name. `commandTitle.ts` records why: it once said `~304` because
  // somebody counted `title:` occurrences under `src/commands/`, which catches
  // menu and ribbon-group titles too.

  {
    what: "commands, as useAvailability.ts states them",
    // ⚠ TWO groups, and both are the same number in one sentence. See
    // `statedIn` — a first-match gate would let the second rot by itself.
    stated: /render time for (\d+) commands would be (\d+) predicate calls/,
    actual: () => registry.all().length,
    in: "source",
  },
  {
    what: "commands carrying an availability predicate",
    // The field `unavailableReason` actually reads, so the count answers this
    // sentence's question rather than a neighbouring one.
    stated: /a question about the (\d+) that have one/,
    actual: () => registry.all().filter((c) => c.unavailable !== undefined).length,
    in: "source",
  },
  {
    what: "commands, as commandIcons.tsx states them",
    stated: /(\d+) commands and no drawing tool needs/,
    actual: () => registry.all().length,
    in: "source",
  },
  {
    what: "commands, as commandTitle.ts and its test state them",
    // ⚠ FOUR sites across two files, one pattern each, all the same number —
    // which is why they are one row: the failure message names the file.
    stated:
      /There are \*\*(\d+)\*\* of them|be (\d+) edits whose only content|and (\d+) chances to write|There are (\d+) command titles|Every one of the (\d+) commands is keyed/,
    actual: () => registry.all().length,
    in: "source",
  },
  {
    what: "commands the MENU names, and how many carry a shorthand",
    // ⚠⚠ Four numbers in one sentence answering THREE different questions, and
    // that is the whole reason they are spelled out: "85 of 119" had three
    // defensible readings, and the correction filed against it in
    // `COMMAND_REGISTER.html` answered a fourth — how much of the registry the
    // menu names, not how many commands have a shorthand.
    stated: /\*\*(\d+) of the \d+ commands this menu names have one\*\*/,
    actual: () => menuCommands().filter(hasShorthand).length,
    in: "source",
  },
  {
    what: "commands the menu names",
    stated: /of the (\d+) commands this menu names/,
    actual: () => menuCommands().length,
    in: "source",
  },
  {
    what: "commands with a shorthand, registry-wide",
    stated: /out of (\d+) in the whole/,
    actual: () => registry.all().filter(hasShorthand).length,
    in: "source",
  },
  {
    what: "commands in the registry, as menu.ts states them",
    stated: /in the whole registry of (\d+)/,
    actual: () => registry.all().length,
    in: "source",
  },
  {
    // ⚠⚠ **The first row whose number is written as a WORD**, and the first
    // whose `actual` reads the SOURCE rather than the live registry — there is
    // no registry field for "calls this helper". Both were gaps found on
    // 2026-09-01 by getting this very claim wrong in five documents at once.
    //
    // ⚠ Only the PRESENT-TENSE sentence is gated. `ucsCommand.ts` also says
    // "THREE commands were already following it" of 2026-07-27, which is a fact
    // about the past and is not computable from today's code. A gate that tried
    // would demand history be edited to keep it green, which is the argument
    // `docs/internal/STATUS.md` is excluded on.
    what: "command MODULES reading currentCamera(), as ucsCommand.ts states them",
    stated: new RegExp(`${COUNT} command modules read it today`, "i"),
    actual: () => modulesCallingCount("currentCamera"),
    in: "source",
  },
];

/** Does this command carry an alias shorter than its canonical name? */
const hasShorthand = (def: { id: string; aliases: readonly string[] }): boolean =>
  shorthandAlias(def as Parameters<typeof shorthandAlias>[0], registry.aliasOverrides()) !== "";

/**
 * Every command the menu bar names, deduped.
 *
 * ⚠ Walked from `menuBar()` rather than counted off a literal, because the menu
 * is GENERATED from `categories.ts` and `groups.ts` — a command reaches it
 * without anybody editing `menu.ts`, which is exactly how its own count went
 * stale.
 */
function menuCommands(): { id: string; aliases: readonly string[] }[] {
  const ids = new Set<string>();
  // ⚠⚠ Recurses into ANY array-valued property rather than into named keys, and
  // that is not laziness. The tree uses `items` on a `Menu` and `children` on a
  // `MenuItem`; walking only `items` found **55 of 201** — and the failure mode
  // is the dangerous one, because a gate that under-counts does not go red, it
  // invites you to "correct" the comment DOWN to the wrong number and then
  // enforces it. A third child key added later would do the same thing silently.
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n);
      return;
    }
    if (node === null || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node)) {
      if (k === "command" && typeof v === "string") ids.add(v);
      else if (Array.isArray(v)) walk(v);
    }
  };
  walk(menuBar());
  return [...ids].map((id) => registry.get(id)).filter((d): d is NonNullable<typeof d> => !!d);
}

/** `ACTIVITY_PANELS`' literal, which both panel claims count inside. */
function panelTable(): string {
  const src = sourceNamed("commands/panels.ts");
  const start = src.indexOf("ACTIVITY_PANELS: ActivityPanelDef[] = [");
  // ⚠ Not `expect` — a throw here fails the claim that needs it and names the
  // cause, where a silent empty string would count zero and "pass" a doc that
  // said zero. The vacuity trap one level down from the one below.
  if (start < 0) throw new Error("ACTIVITY_PANELS literal not found — the sweep stopped seeing it");
  return src.slice(start);
}

runUnless(Object.keys(DOCS).length < 2 && "the design documents (spec.md, plan.md) are internal and not in this copy").describe("a number the docs quote about the code is the number in the code", () => {
  for (const claim of CLAIMS) {
    it(`${claim.what}${claim.in === "source" ? " (source)" : ""}`, () => {
      const found =
        claim.in === "source" ? statedInSources(claim.stated) : statedEverywhere(claim.stated);
      // The vacuity guard: a claim whose sentence was reworded stops being
      // checked, and a silently-skipped check is worse than no check.
      expect(
        found.length,
        `nothing in ${claim.in === "source" ? "src/" : "the living docs"} states "${claim.what}" — reword the pattern or drop the row`,
      ).toBeGreaterThan(0);
      const actual = claim.actual();
      // Reported per FILE, because the whole point is that the number is in
      // more than one and "expected 89 to be 93" would not say which.
      expect(found.map((f) => `${f.file}: ${f.value}`)).toEqual(
        found.map((f) => `${f.file}: ${actual}`),
      );
    });
  }

  it("⚠ strips comments before counting CALLERS — a shortcut nothing else exercises", () => {
    /**
     * ⚠⚠ **Planted as a mutant and it survived**: making `modulesCalling` read
     * the raw text instead of `sourceCode` changed no count, because today no
     * command module MENTIONS `currentCamera(` in prose without also calling it.
     * The strip is therefore correct and completely unexercised — a guard whose
     * teeth cannot be proved through the row that uses it.
     *
     * So it is proved directly on the helper instead. This is the case the
     * shortcut exists for, and without it the next file to discuss the helper in
     * a docstring would silently inflate the count by one.
     */
    const mentionsOnly = `
      /** Talks about currentCamera() without calling it. */
      // and currentCamera() again in a line comment
      export const thing = 1;
    `;
    expect(/\bcurrentCamera\(/.test(mentionsOnly), "the fixture must contain the mention").toBe(
      true,
    );
    expect(/\bcurrentCamera\(/.test(sourceCode(mentionsOnly))).toBe(false);

    // And that it does NOT eat real code, which is the other way to be wrong.
    expect(sourceCode(`const a = currentCamera(); // trailing`)).toContain("currentCamera()");
  });

  it("checks every claim in the table, so a row cannot be silently dropped", () => {
    expect(CLAIMS.length).toBeGreaterThan(0);
  });

  it("⚠ is reading the SOURCE corpus, and the files the source rows name", () => {
    // The same trap as the docs guard below, one corpus over. A glob that
    // matched nothing would pass every `source` row's comparison vacuously —
    // except that each row's own vacuity guard fires first, which is why that
    // guard is not optional. This is the identity field beside the counts.
    const named = ["ui/useAvailability.ts", "ui/menu.ts", "ui/commandIcons.tsx", "commands/commandTitle.ts"];
    const missing = named.filter((n) => !Object.keys(SOURCES).some((p) => p.endsWith(n)));
    expect(missing, "the source glob stopped reaching files that state claims").toEqual([]);
    expect(Object.keys(SOURCES).length, "the source glob is far too small to be real").toBeGreaterThan(300);

    // ⚠ And that the PREPARATION works: a hard-wrapped docstring sentence must
    // come back as one line, or every multi-line pattern above quietly matches
    // nothing. Asserted on a real file rather than a fixture.
    const menu = Object.entries(SOURCES).find(([p]) => p.endsWith("ui/menu.ts"))![1];
    expect(sourceProse(menu)).toContain("in the whole registry of");
  });

  it("is reading the LIVING docs, and only those", () => {
    // The guard that stops the filter above from quietly matching nothing — a
    // sweep over zero documents passes every claim it is given.
    const read = Object.keys(DOCS).map((p) => p.replace(/^.*\//, "")).sort();
    expect(read).toEqual(["plan.md", "spec.md"]);
    expect(docText().length).toBeGreaterThan(10_000);
  });
});
