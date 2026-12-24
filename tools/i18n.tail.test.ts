import { expect, test } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { censusOf, UNCOUNTED, type Sentence } from "../src/i18n/drafterFacingCensus";
import { registry } from "../src/commands/registry";
import { CATALOG } from "../src/i18n/catalog";

/**
 * ⚠⚠⚠ **WHAT THE CENSUS TAIL ACTUALLY IS — because "159" has been quoted as a
 * to-do list three sessions running, and it is not one.**
 *
 * `drafterFacingCensus.test.ts` counts drafter-facing strings that are outside
 * every inventory. That number is the right GATE — it must not grow — but it is
 * the wrong estimate of remaining work, because most of what it counts will
 * never be migrated:
 *
 * | bucket | why it is not work |
 * |---|---|
 * | **already in the catalogue** | the literal is a catalogue VALUE, reached by a key the census cannot see. Command titles (`cmd.<id>.title`), panel labels and purposes (`panel.<id>.label` / `.purpose`), category names — all DERIVED from an id, so the sweep reads the English and reports it unmeasured |
 * | **undo labels** | canonical by ruling — the undo list must read the same for two drafters sharing a file |
 * | **not prose** | `"${w} × ${h}"`, an STL vertex line, a CSS font shorthand, a magic-byte signature, a Windows path glob, the version string |
 *
 * ⚠⚠ **The catalogue-VALUE test replaced a list of key FAMILIES, and the list
 * was already wrong when it was written.** The first version knew only about
 * `cmd.<id>.title`, so all nine of `panels.ts`'s `purpose` strings sat in the
 * REAL bucket — and `panelPurpose()` has resolved them from
 * `panel.<id>.purpose` since the shell slice landed. **I read that list as a
 * work queue and was one edit from re-translating nine finished strings.**
 * Asking the catalogue cannot go stale as families are added.
 *
 * ⚠ Its limit, stated: a literal that MATCHES a catalogue value it is unrelated
 * to is classified as done. That is a false negative in the safe direction for
 * an estimate, and the wrong direction for a gate — which is one more reason
 * this file is a report and not one.
 *
 * ⚠ **This writes a report; it asserts nothing.** A threshold on what is LEFT
 * would be crossed by finishing the work — the shape `drafterFacingCensus`
 * already warns about — and a pinned split would rot on the first migration.
 * The gate stays where it is; this tells you what the gate is counting.
 *
 * ⚠⚠ A VITEST FILE rather than a plain script, for the same reason
 * `surface.census.test.ts` is one: `registry.ts` transitively imports
 * `manifold-3d`, whose `.wasm` Node cannot resolve on its own.
 *
 * Run by `npm run tail`, which writes `i18n-tail.txt` (gitignored — it changes
 * on every migration, and a tracked copy would be one more thing to go stale).
 */
const SOURCES: Record<string, string> = import.meta.glob("../src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** ⚠ Kept in step with `drafterFacingCensus.test.ts` BY HAND — see the note there. */
const OUT_OF_SCOPE = ["src/i18n/", "src/generated/", "src/ui/common/", "src/licensing/"];
const asSrc = (p: string): string => `src/${p.replace(/^\.\.\/src\//, "")}`;
const inScope = (p: string): boolean =>
  !p.includes(".test.") && !p.endsWith("commandIcons.tsx") && !OUT_OF_SCOPE.some((s) => p.includes(s));

/** Letters outside every `${…}` hole. Three runs of three is the census's own bar. */
const proseWords = (text: string): number =>
  (text.replace(/\$\{[^}]*\}/g, " ").match(/[A-Za-z]{3,}/g) ?? []).length;

/**
 * ⚠⚠ **AN EXPLICIT TIMEOUT, because 5000ms was a DEFAULT nobody chose.**
 *
 * This body is a census of the whole of `src/` — it grows with the repository
 * and it competes with every other file vitest runs in parallel. Alone it takes
 * ~1.3s. On 2026-08-29 it began timing out at 5s when two subprocess-heavy tool
 * tests were added (`bundleAudit.checks`, `markListsAgree`): nothing about this
 * test changed, the machine simply got busier.
 *
 * ⚠ Confirmed by A/B rather than assumed — removing those two files and
 * re-running the suite was green at 420 files, so the cause was contention and
 * not a regression here.
 *
 * ⚠⚠ **A test whose pass depends on how many OTHER tests are running is flaky
 * by construction**, and the next thing anybody adds trips it again. The
 * timeout is the thing that was wrong: a whole-source census measured against a
 * framework default is a number no one picked for this work.
 */
/**
 * ⚠⚠⚠ **STRUCTURAL, NOT POSITIONAL — the three rules this replaced all answered
 * "how far is this from a marker" rather than "what is this".**
 *
 * Measured on 2026-08-29, five strings were in the REAL bucket that are undo
 * labels, every one of them for a reason about LAYOUT:
 *
 * | | why it was missed |
 * |---|---|
 * | `layoutCommands.ts:875` | `ctx.modify(` sits **nine** lines above its label and the lookback window was **seven** |
 * | `arrayGrips.ts:66` | `arrayGripLabel` is eight lines above, so the LAST entries of a long literal map fell out of the window while the FIRST ones stayed in |
 * | `applyIncoming.ts:185` | the label argument to `new RestoreCommand`, which the window never named |
 * | `PropertiesPanel.tsx:280` | second argument to an undo wrapper not called `ctx.modify` |
 * | `dimCommands.ts`, the `"Dimension style fit"` label | `/^\s*label:/` was anchored to the START of a line, and this one sits mid-line in a single-line `return` — **five siblings written across three lines bucketed correctly and this one did not** |
 *
 * ⚠⚠ So a reflow moved a string between *"work to do"* and *"never migrate"*,
 * with nothing reporting it. **The bucket was decided by where a line break
 * fell.**
 *
 * ## ⚠ Two earlier attempts failed, and how
 *
 * Loosening the line anchor alone ALSO swept up `themes.ts`'s
 * `label: "Grab point outline"` — a theme token's display name, rendered beside
 * its swatch — into *never migrate*. Restricting it to command FILES then threw
 * three genuine undo labels back out. **Both attempts tuned the instrument
 * instead of reading what moved**, which is why this one is built from a
 * seven-case test set and measured against it.
 */
/**
 * ⚠⚠ `writeDefinition` is here because it IS a `new RestoreCommand(...)` under
 * another name — a local helper three commands share so the block table is
 * never written outside the history engine. The detector reads a CALL FORM, so
 * a helper is invisible to it however plainly it is an undo command, and the
 * label passed through one reads as unmeasured drafter-facing prose.
 *
 * That is `echoInventory`'s finding again, in a second instrument: a list of
 * call forms is not coverage, and the one thing that finds the next omission is
 * a string turning up in the tail that plainly should not be there.
 *
 * ⚠⚠ **`graphEdit` on 2026-09-02, found exactly the way the paragraph above
 * says the next one would be.** §17's graph commands pass their undo label as
 * `graphEdit(drawing, next, label, detail)` — the same helper-around-a-Command
 * shape as `writeDefinition` — and every label that went through it was
 * unmeasured. It stayed invisible because the labels there were two words
 * (`Move n2`, `Disconnect n3.x`) and the census's three-word prose test never
 * reached them; `NODEPICK`'s `Detach from pick` was the first that did, and it
 * turned up in the tail plainly not belonging there.
 *
 * ⚠ **Two omissions, both from the same cause, is the finding.** The list is
 * of CALL FORMS, and this repo keeps writing one helper per table it must not
 * write outside the history engine. Whatever is added next, expect a third.
 */
const UNDO_CALLEE = /(^|\.)(modify|commit|apply|graphEdit|writeDefinition)$|^new [A-Z][\w$]*Command$/;
const LABEL_PROP = /(?:^|[{,(])\s*label:\s*["`]/;
/** ⚠ SCREAMING_CASE at module scope is a DATA TABLE, never a command result. */
const DATA_TABLE = /^[A-Z][A-Z0-9_]*$/;

/**
 * The callee of the innermost call this STRING sits inside, at any distance.
 *
 * ⚠⚠ **Scanned back from the string's own column, not from the end of its
 * line** — and the first version did the latter. On a single-line
 * `ctx.modify([a], [b], "Remove fit point");` the end of the line is AFTER the
 * call has closed, so the scan walked straight past its own `(` and found
 * nothing. **Seven undo labels the old window had caught fell into the work
 * bucket**, all of them one-liners, which is the mirror of the defect this
 * function replaced: that one missed calls too far ABOVE, this one missed calls
 * that had already closed to the RIGHT.
 */
function enclosingCallee(lines: string[], lineIdx: number, col: number): string {
  const src = lines.slice(0, lineIdx).join("\n") + (lineIdx > 0 ? "\n" : "") +
    (lines[lineIdx] ?? "").slice(0, col);
  let depth = 0;
  for (let i = src.length - 1; i >= 0; i--) {
    const c = src[i];
    if (c === ")") depth++;
    else if (c === "(") {
      if (depth === 0) {
        const m = /(new\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*$/.exec(
          src.slice(Math.max(0, i - 80), i),
        );
        return m ? (m[1] ? "new " : "") + m[2] : "";
      }
      depth--;
    }
  }
  return "";
}

/** The nearest declaration name at or above this line. */
function enclosingDecl(lines: string[], lineIdx: number): string {
  for (let i = lineIdx; i >= 0; i--) {
    const m = /^\s*(?:export\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Za-z_$][\w$]*)/.exec(
      lines[i] ?? "",
    );
    if (m) return m[1]!;
  }
  return "";
}

function isUndoLabel(lines: string[], line: number, text: string): boolean {
  const idx = line - 1;
  const decl = enclosingDecl(lines, idx);
  // ⚠ Where the string actually starts. `indexOf` on the raw text is enough:
  // the census already located this line by it.
  const raw = lines[idx] ?? "";
  const at = raw.indexOf(text.slice(0, 24));
  if (UNDO_CALLEE.test(enclosingCallee(lines, idx, at < 0 ? raw.length : at))) return true;
  if (/[Gg]ripLabel|undoLabel/.test(decl)) return true;
  // ⚠ A `label:` property is an undo label UNLESS it sits in a data table —
  // `THEME_TOKENS`, `STANDARD_PATTERNS` — whose labels are display names.
  return LABEL_PROP.test(lines[idx] ?? "") && !DATA_TABLE.test(decl);
}

test("write the i18n tail report", { timeout: 60_000 }, () => {
  const byFile = new Map<string, string[]>();
  const rows: Sentence[] = Object.entries(SOURCES)
    .map(([p, src]) => [asSrc(p), src] as const)
    .filter(([p]) => inScope(p))
    .flatMap(([p, src]) => {
      byFile.set(p, src.split("\n"));
      return censusOf(p, src);
    });
  if (rows.length < 250) throw new Error(`the walk found ${rows.length} rows — the glob has changed`);

  const uncounted = rows.filter((r) => (UNCOUNTED as readonly string[]).includes(r.reach));
  const titles = new Set(registry.all().map((d) => d.title));
  if (titles.size < 200) throw new Error(`the registry gave ${titles.size} titles — it did not load`);
  /** Every English string the catalogue already holds, whatever key reaches it. */
  const inCatalogue = new Set(Object.values(CATALOG as Record<string, string>));
  if (inCatalogue.size < 1000) throw new Error(`the catalogue gave ${inCatalogue.size} values`);

  const buckets: Record<string, Sentence[]> = {};
  for (const r of uncounted) {
    const lines = byFile.get(r.file)!;
    const line = lines[r.line - 1] ?? "";
    const before = lines.slice(Math.max(0, r.line - 7), r.line).join("\n");
    const kind = inCatalogue.has(r.text) || titles.has(r.text)
      ? "already in the catalogue (derived key)"
      : isUndoLabel(byFile.get(r.file)!, r.line, r.text)
        ? "undo label (canonical by ruling)"
        : proseWords(r.text) < 3 || /\\\\|\\r\\n|\\x[0-9a-f]/i.test(r.text)
          ? "not prose (format, id, path, signature)"
          : "REAL — a string a drafter reads";
    (buckets[kind] ??= []).push(r);
  }

  const order = [
    "REAL — a string a drafter reads",
    "already in the catalogue (derived key)",
    "undo label (canonical by ruling)",
    "not prose (format, id, path, signature)",
  ];
  const out = [
    `i18n tail — ${uncounted.length} strings outside every inventory`,
    "",
    ...order.map((k) => `  ${String(buckets[k]?.length ?? 0).padStart(4)}  ${k}`),
    "",
    "⚠ Only the first bucket is work. The others are counted by the gate and",
    "  will never be migrated — see the header of tools/i18n.tail.test.ts.",
    "",
    ...order.flatMap((k) => [
      `── ${k} (${buckets[k]?.length ?? 0}) ──`,
      ...(buckets[k] ?? [])
        .map((r) => `  ${r.reach.padEnd(9)} ${r.file}:${r.line}  ${JSON.stringify(r.text).slice(0, 100)}`)
        .sort(),
      "",
    ]),
  ].join("\n");
  writeFileSync(new URL("../i18n-tail.txt", import.meta.url), out);
});

/**
 * ⚠⚠⚠ **THE CLASSIFIER'S TEST SET — nine positions whose right answer was
 * established BY HAND, so the next change to `isUndoLabel` is measured rather
 * than guessed.**
 *
 * Three versions of this classifier shipped wrong answers, and every one was
 * found by reading the output rather than by a test:
 *
 * 1. `/^\s*label:/` bucketed by where a line break fell — five siblings across
 *    three lines counted, the sixth on one line did not.
 * 2. Loosening that anchor swept `themes.ts`'s display labels into *never
 *    migrate*; restricting it to command FILES threw three real undo labels out.
 * 3. The structural rewrite scanned back from the END of the line, so seven
 *    single-line `ctx.modify(…, "label")` calls fell out — the call had already
 *    closed to the right.
 *
 * **Each of those was a green run.** Nothing in the suite could tell a bucket
 * from a wrong bucket, because nothing asserted a single answer. This does.
 *
 * ⚠ The two NOT-undo cases carry as much weight as the five: a rule that calls
 * everything an undo label reports zero work and passes every count check.
 */
const CLASSIFIER_CASES: readonly [string, number, string, boolean][] = [
  // Missed because `ctx.modify(` sat NINE lines above and the window was seven.
  // ⚠ 1076 → 1078 on 2026-10-13: a comment above it was reworded to take a
  //   product name out and gained two lines. Re-aimed on this guard's instruction.
  // ⚠ 1078 → 1079 on 2026-10-19: MVIEW's presets now go through
  //   `arrangeViewports`, one line longer. Re-aimed on the same instruction.
  // ⚠ 1079 → 1085 on 2026-10-19: MVIEW's docstring gained the "Inside the
  //   dashed line" ruling, six lines longer. Re-aimed on the same instruction.
  // ⚠ 1085 → 1092 on 2026-10-21: LAYOUT New and Fit offer the drawing's
  //   default paper (ISO A1 metric), seven lines longer. Re-aimed likewise.
  // ⚠ 1092 → 1093 on 2026-12-16: layoutCommands shifted by one line. Re-aimed likewise.
  ["src/commands/layout/layoutCommands.ts", 1093, "Viewport layer override", true],
  // The LAST entry of a long literal map, past the old lookback window.
  ["src/engine/scene/arrayGrips.ts", 66, "Change the angle to fill", true],
  // The label argument to `new RestoreCommand` — a Command's undo-list entry.
  ["src/net/applyIncoming.ts", 185, "edits from another drafter", true],
  // Second argument to an undo wrapper that is not named `ctx.modify`.
  // ⚠ 316 → 354 on 2026-12-17: PropertiesPanel Drawing Overview card + SSR
  //   useSyncExternalStore snapshot added above it. Re-aimed on this guard's own instruction.
  // ⚠ 354 → 357 on 2026-12-23: Track C added block/component action imports above it.
  ["src/ui/panels/PropertiesPanel.tsx", 357, "Change plot style", true],
  // Mid-line `label:` in a single-line return; five siblings bucketed correctly.
  // ⚠ 766 → 767 on 2026-09-07: QDIM added one import line above it. A case
  // pinned to a LINE NUMBER re-aims every time anything is inserted earlier in
  // the file, and its own failure message says which line to move it to — which
  // is what makes it survivable rather than mysterious.
  // ⚠ 751 → 766 on 2026-09-05: `undoPerStep` and its comment were added above
  //   it. Re-aimed on this guard's own instruction, after first removing a
  //   quoted copy of the literal from that comment — with two candidates the
  //   pin would have been a coin toss, which is what it said.
  // ⚠ 767 → 795 on 2026-09-11: `currentDimStyleId` and its docblock were added
  //   above it, so the eleven `drafting.dimStyle` reads could go through one
  //   function. Re-aimed on this guard's own instruction, which named the new
  //   line rather than only reporting a mismatch — the second time this pin has
  //   paid for being a line number instead of a search.
  // ⚠ 795 → 796 on 2026-10-13: a comment above it was reworded to take a product
  //   name out and gained a line. Re-aimed on this guard's own instruction.
  // ⚠ 796 → 797 on 2026-10-30: fix/098 imported `hasFootInchForm` at the top
  //   of the file. Re-aimed on this guard's own instruction.
  // ⚠ 797 → 804 on 2026-10-30: fix/105 widened that units import to seven
  //   lines. Re-aimed on this guard's own instruction.
  // ⚠ 829 → 814 on 2026-12-12: `axisFor` moved out to `linearAxis` in `linearGeometry.ts`.
  ["src/commands/annotate/dimCommands.ts", 821, "Dimension style fit", true],
  /**
   * ⚠⚠ **The `graphEdit` helper, added 2026-09-02** — §17's whole command family
   * passes its undo label through it, and every one was unmeasured until a
   * three-word one appeared. Pinned here because adding the callee to the regex
   * changed nothing this list could see: the two cases below and the five above
   * all passed identically before and after, so the fix was unmeasured in
   * exactly the way this list exists to prevent.
   */
  ["src/commands/graph/nodePickCommands.ts", 218, "Detach from pick", true],
  /**
   * ⚠⚠⚠ **SINGLE-LINE `ctx.modify(…, "label")` — and this case was MISSING from
   * the first version of this list, which is the whole lesson.**
   *
   * Every one of the five cases above has its label on its OWN line, so a scan
   * that walks back from the end of the line still finds the call. The mutant
   * that restores that bug therefore PASSED against the original seven — while
   * seven real undo labels, all one-liners, sat in the work bucket.
   *
   * **A test set assembled from the failures you happened to find covers the
   * failures you happened to find.** These two are the shape that was missing.
   */
  // ⚠ 283 → 285 on 2026-09-05: SPLINE's method prompt gained a `keywords:`
  //   array two lines above it. Re-aimed on this guard's own instruction.
  // ⚠ 285 → 287 on 2026-10-06: the two tangent prompts above it each gained
  //   a `measures:` line (fix/066-ucs-commands). Re-aimed the same way.
  ["src/commands/draw/spline.ts", 287, "Remove fit point", true],
  ["src/commands/group/groupCommands.ts", 265, "Remove from group", true],
  // ⛔ A THEME TOKEN's display name, rendered beside its swatch. Not undo.
  // ⚠ 90 → 115 on 2026-09-19: the `light` preset gained a 25-line comment recording
  //   why its accent and danger are darker than the obvious iOS blue/red (they failed
  //   WCAG AA). Re-aimed on this guard's own instruction.
  // ⚠ 115 → 144 on 2026-09-29, and the LITERAL changed too: grip colours became
  //   their own tokens, the rest label lost its wrong "outline", and two labels were
  //   added. Re-aimed at the hot grip's label — still a theme display name, still
  //   not undo. The comment above the table says OUTLINE unquoted, so this is the
  //   only candidate.
  // ⚠ 144 → 132 on 2026-12-15: light preset comment shortened when moving to Draft purple.
  ["src/theme/themes.ts", 131, "Grab point (active)", false],
  /**
   * ⛔ A UI-scale preset's display name in a data table. Not undo.
   *
   * ⚠ **This case replaced `pattern.ts:56` on 2026-08-29, and the pin is what
   * said so.** That line held `description: "Iron, brick, stone masonry"` until
   * the pattern table gained a `descriptionKey`; the case's own
   * "no longer holds — re-aim this case" branch fired on the next run rather
   * than the assertion silently passing over a line that had changed meaning.
   * A position is a claim about a file, and files move.
   */
  // ⚠ 74 → 99 on 2026-09-19: same 25-line comment as the case above. Both moved by
  //   exactly 25, which is itself the tell that one insertion caused both.
  // ⚠ 99 → 125 on 2026-09-29: the grip-token docblock and two preset lines ×3
  //   were added above it. Re-aimed on this guard's own instruction.
  // ⚠ 125 → 113 on 2026-12-15: light preset comment shortened above it.
  ["src/theme/themes.ts", 112, "Compact", false],
];

test("⛔ the undo-label classifier answers the nine cases it got wrong before", () => {
  const wrong: string[] = [];
  for (const [file, line, text, want] of CLASSIFIER_CASES) {
    const lines = (readFileSync(new URL(`../${file}`, import.meta.url), "utf8") as string).split("\n");
    // ⚠ The line must still hold the string, or this is aimed at nothing — an
    // edit above it moves every case silently.
    if (!(lines[line - 1] ?? "").includes(text)) {
      // ⚠ Say WHICH of the two things happened. A pin fails for two very
      // different reasons — the line MOVED under an edit above it, which is
      // bookkeeping, or the line CHANGED MEANING, which is the finding this pin
      // exists for — and reporting them identically made the second look like
      // the first. Twice in one session the message sent a reader to hunt for a
      // number the file already knew.
      const at = lines
        .map((l, i) => (l.includes(text) ? i + 1 : 0))
        .filter((n) => n > 0);
      const where =
        at.length === 1
          ? `it MOVED to line ${at[0]} — re-aim this case to ${at[0]}`
          : at.length === 0
            ? `the file no longer contains it ANYWHERE — this case is testing nothing, and the behaviour it pinned is unmeasured until it is replaced`
            : `it appears at lines ${at.join(", ")} — re-aim deliberately, a pin with more than one candidate is a coin toss`;
      wrong.push(`${file}:${line} no longer holds ${JSON.stringify(text)}: ${where}`);
      continue;
    }
    const got = isUndoLabel(lines, line, text);
    if (got !== want) {
      wrong.push(`${file}:${line} ${JSON.stringify(text)} → ${got ? "undo" : "REAL"}, wanted ${want ? "undo" : "REAL"}`);
    }
  }
  expect(wrong, wrong.join("\n")).toEqual([]);
});
