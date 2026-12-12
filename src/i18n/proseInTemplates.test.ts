import { describe, expect, it } from "vitest";
import { codeWithoutComments } from "./sourceScan";

/**
 * ⛔⛔ **PROSE INSIDE A TEMPLATE LITERAL, REACHING A DRAFTER.**
 *
 * The class that no i18n instrument in this repository could see, found twice on
 * 2026-09-03 and both times by reading rather than by any guard:
 *
 * - `importFormats.ts` echoed `` `Imported ${n} entity/entities` `` — untranslated,
 *   a slash-plural, and the full stop concatenated in JavaScript.
 * - `src/net/draftSocket.ts` produced FOUR finished English sentences through an
 *   `onStatus` callback whose comment read *"Shown to the drafter. Already
 *   worded."* — in a directory that imports no `t` and never has.
 *
 * ⚠⚠ **Why nothing saw them.** The echo inventory matches a CALL FORM and reads
 * the first token of the argument; a template literal is not that shape. The
 * census scans for prose but does not reach a template literal in these files.
 * And `i18n-tail.txt` — the list of everything outside every inventory —
 * contained neither. **A string can be absent from the tail and still be English
 * on a drafter's screen.**
 *
 * ⚠⚠ **This guard keys on DESTINATION, not on shape, and that is the whole
 * design.** A first attempt scanned for "template literal with two words near a
 * word like `message`" and returned 12 candidates of which **3 were real** — it
 * found one of the four `net/` strings, and by accident, because `o.message`
 * happened to sit nearby. **A detector that finds a quarter of a class and
 * reports a count is worse than one that finds none**, because the count reads
 * as coverage. What separates the real ones is not how they are written but
 * where they GO.
 */

/** Calls whose argument is read aloud to a drafter. */
const SINKS = [
  /\.echo\(\s*`/,
  /\bonStatus\(\s*`/,
  /\bonNotice\(\s*`/,
  /\btitle=\{\s*`/,
  /\baria-label=\{\s*`/,
  /\bplaceholder=\{\s*`/,
];

/**
 * Two alphabetic words: a sentence, not an id or a path.
 *
 * ⚠⚠ **Interpolations are blanked FIRST, and the guard failed its own founding
 * case without that.** `` `Imported ${n} entity/entities` `` has no two adjacent
 * words — `${n}` sits between them and `entity/entities` has a slash, not a
 * space. The first version of this regex therefore did not match the very
 * string that caused this file to be written, and the vacuity check below is
 * what said so. **A detector is not finished when it is written; it is finished
 * when it catches the thing it was written for.**
 *
 * ⛔⛔ **THE ONE-WORD HOLE IS CLOSED, and how it was found matters more than the
 * fix.** This file used to state it as an accepted limit — *"a ONE-word sentence
 * such as `` `${n} items` `` is not caught"* — and on 2026-09-08 a French build
 * printed **`Imported 36 entités, 2 définitions de bloc, 1 calque.`** on every
 * IMPORT. Found by DRIVING, not by any guard.
 *
 * ⚠⚠ **The founding case and the miss are the SAME SENTENCE at different stages
 * of being translated:**
 *
 * | literal | after blanking holes | seen? |
 * |---|---|---|
 * | `` `Imported ${n} entity/entities` `` | `Imported  entity/entities` | yes — two words |
 * | `` `Imported ${tPlural("count.entities", n)}` `` | `Imported` | **no — one word** |
 *
 * **Keying the noun — the correct i18n move — pushed the remaining English out
 * of the detector's reach.** A string does not have to get worse to escape a
 * guard; it can escape by getting better in the part the guard was reading.
 *
 * ⚠ So the threshold is now ONE word of three letters or more, and the fear that
 * justified the old limit was measured rather than assumed: over the whole tree
 * the broadened matcher returns **four** sites and **all four are real English
 * reaching a drafter**. The first attempt described above returned 12 with 3
 * real; this is not that.
 */
const withoutHoles = (lit: string) => lit.replace(/\$\{[^}]*\}/g, " ");
const PROSE_WORDS = /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}/;
/** ⚠ Three letters, so `${a}/${b}` and `${x}, ${y}` still say nothing. */
const ONE_WORD = /[A-Za-z]{3,}/;
const PROSE = {
  // ⚠ BOTH, not the new one alone: `of it` is two words of two letters and
  // would be lost if the one-word rule replaced rather than joined the old.
  test: (lit: string) => {
    const inner = withoutHoles(lit).replace(/^`|`$/g, "");
    return PROSE_WORDS.test(inner) || ONE_WORD.test(inner);
  },
};

/**
 * **The three this guard newly sees and that are NOT fixed yet — a RATCHET.**
 *
 * ⚠⚠ **It is asserted in BOTH directions**: an offender missing from here fails
 * (a new one appeared), and an entry here with nothing left to find ALSO fails
 * (it was fixed and the list went stale). A list that only ever forgives is a
 * floor under remaining work that success walks straight through.
 *
 * ⚠ Each is named with what makes it more than a keying job, because that is the
 * reason it is here rather than done:
 */
const NOT_YET_KEYED: readonly { path: string; why: string }[] = [
  /**
   * ⚠⚠ Two of the three this guard newly saw on 2026-09-08 were keyed the same
   * night, and the one that looked hardest was the EASIEST:
   *
   * - `solidEditCommand.ts` — listed as needing a ruling on what `KIND_LABEL` is
   *   FOR. **The ruling was already in `catalog.ts`, two screens from the
   *   question**: the table stays canonical because it names the UNDO entry
   *   written into the version log, and display sentences are keyed PER KIND
   *   beside it. Three keys, and `cap()` went with them.
   * - `SnapDiagram.tsx` — interpolated the RAW `SnapKind`, so a French screen
   *   reader said *"endpoint snap"*. It now carries the row's own translated
   *   label through `snapLabel`.
   */
  {
    /**
     * ⛔⛔ **NOT "portable" — SHARED SOURCE.** I keyed this, and
     * `portableDrift.test.ts` failed: `ui/common/SizeSelect.tsx` is asserted
     * **byte-identical to Redline's copy**, so changing it here requires the
     * same edit in another product on the same commit. My first reason for this
     * exemption said "ui/common is portable, so the string must arrive as a
     * prop" — true, and not the blocker. **The guard knew the real one.**
     *
     * ⚠ The prop is still the right shape when it is done; it just cannot be
     * done from one repo.
     *
     * ## ⚠⚠ AND THE COST WAS MEASURED ON 2026-09-09, which changes the entry
     *
     * This read as a SCHEDULING problem — *"needs a coordinated edit in both
     * repos"* — as though the only thing in the way were two commits landing
     * together. Counted, it is not:
     *
     * | | Draft | Redline |
     * |---|---|---|
     * | callers of `SizeSelect` | **0** | **6** (`PropertiesBar` x4, `PropertiesPanel` x2) |
     * | an i18n layer to key it into | yes | **none** |
     *
     * So the string is DEAD in the repo that could translate it and LIVE in the
     * repo that cannot. Making `ariaLabel`'s preset half a required prop adds
     * **six English literals to Redline** — text no catalogue there can reach —
     * **to remove one string from a component Draft never renders.**
     *
     * ⚠⚠ **This repository has already measured and rejected that exact trade.**
     * `Select`'s `placeholder` was made required on 2026-08-27 and reverted
     * within the hour: 116 call sites across both repos, *"~18 catalogue keys
     * and ~98 English literals for text almost none of them can ever render —
     * inflating the untranslated surface to remove one string"*. A
     * language-neutral default was chosen and zero call sites moved.
     *
     * ⛔ **Left as a ratchet entry rather than quietly closed**, because the
     * string IS still a hardcoded English frame around a translated fragment and
     * the day `SizeSelect` gains a Draft caller that changes. What is corrected
     * here is only the REASON — a blocker stated as scheduling invites the next
     * session to "just do it in both repos", and the cost is the actual answer.
     */
    path: "src/ui/common/SizeSelect.tsx",
    why: "byte-identical to Redline's copy (portableDrift), and the fix costs six English literals THERE to remove one string Draft never renders — measured 2026-09-09, by decision",
  },
];

/**
 * ⚠⚠ **`codeWithoutComments` rather than a stripper written here.** That
 * function exists because two guards rolled their own, used a regex that only
 * removed a `//` comment starting a line, and an apostrophe in *"Draft's"* at
 * the end of a code line opened a string that never closed — **every quote
 * after it was read with inverted parity**, and one of them reported a file
 * clean while it held `${n} layout(s) were not exported` four hundred lines
 * further down. A scanner out of phase does not crash; it reports what a clean
 * file reports. There is no reason for this file to make that mistake a third
 * time.
 */
const strip = (src: string): string => codeWithoutComments(src);

/**
 * ⚠ `import.meta.glob` rather than `node:fs`, which a test under `src/` has no
 * types for — the reason `tools/` exists and the register's gate lives there.
 */
const RAW: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

function sources(): { path: string; text: string }[] {
  return Object.entries(RAW)
    .filter(([path]) => !/\.test\.tsx?$/.test(path))
    // ⚠ VENDORED, and DO NOT EDIT HERE. `licensing/core/text.ts` is the DEFAULT
    // English table a translation overlays — English by design, and a fix here
    // would be edited over by the next sync from amalgative-support.
    .filter(([path]) => !path.includes("licensing/core/"))
    .filter(([path]) => !path.includes("__fixtures__"))
    .map(([path, text]) => ({ path: path.replace(/^\.\.\//, "src/"), text }));
}

/** The literal a sink is handed, from its opening backtick to the close. */
function literalAt(text: string, from: number): string {
  const start = text.indexOf("`", from);
  if (start < 0) return "";
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") { i += 2; continue; }
    if (text[i] === "`") return text.slice(start, i + 1);
    i += 1;
  }
  return "";
}

function offenders(): string[] {
  const found: string[] = [];
  for (const f of sources()) {
    const text = strip(f.text);
    for (const sink of SINKS) {
      const re = new RegExp(sink.source, "g");
      for (const m of text.matchAll(re)) {
        const lit = literalAt(text, m.index!);
        if (!PROSE.test(lit)) continue;
        const line = text.slice(0, m.index!).split("\n").length;
        found.push(`${f.path}:${line} ${lit.replace(/\s+/g, " ").slice(0, 70)}`);
      }
    }
  }
  return found.sort();
}

describe("⛔ no drafter-facing sink is handed a template literal of prose", () => {
  it("⚠⚠ the matcher really matches — otherwise this passes by finding nothing", () => {
    /**
     * The vacuity check, and it is not optional: every shape below is one that
     * SHIPPED in this repository. A guard for a class nobody can reproduce is a
     * guard nobody can trust.
     */
    const shipped = [
      'ctx.echo(`Imported ${n} entity/entities`)',
      // ⛔ The one-word shapes, which this guard could not see until 2026-09-08.
      // The first is the sentence a French drafter read on every IMPORT.
      'ctx.echo(`Imported ${tPlural("count.entities", entities)}`)',
      "ctx.echo(`${cap(KIND_LABEL[sel.ref.kind])} moved.`)",
      "aria-label={`${kind} snap`}",
      "opts.onStatus(`Connected to ${opts.room}.`)",
      "session?.echo(`“${mark}” on ${branch} — run VRESTORE`)",
      "title={`Click for how to open at this version`}",
    ];
    for (const s of shipped) {
      const hit = SINKS.some((re) => re.test(s));
      expect(hit, `the matcher no longer sees: ${s}`).toBe(true);
      expect(PROSE.test(literalAt(s, 0)), `no prose seen in: ${s}`).toBe(true);
    }
  });

  it("⚠ and it does NOT fire on an interpolation with no prose in it", () => {
    // `${a}/${b}` is a path, `${n}` is a number. Neither is a sentence, and a
    // guard that flagged them would be turned off within a week.
    expect(PROSE.test("`${dir}/${file}`")).toBe(false);
    expect(PROSE.test("`${count}`")).toBe(false);
    expect(PROSE.test("`${x}, ${y}`")).toBe(false);
  });

  it("⚠ it reads past comments rather than into them", () => {
    const src = "// ctx.echo(`this is prose in a comment`)\nconst a = 1;\n";
    expect(strip(src)).not.toContain("prose in a comment");
    // ...and the line count survives, so reported positions stay true.
    expect(strip(src).split("\n").length).toBe(src.split("\n").length);
  });

  it("covers a real tree, not an empty one", () => {
    expect(sources().length).toBeGreaterThan(200);
  });

  it("⛔ none in the tree, beyond the three named above", () => {
    const unexpected = offenders().filter(
      (o) => !NOT_YET_KEYED.some((k) => o.startsWith(`${k.path}:`)),
    );
    expect(
      unexpected,
      "a drafter-facing call is handed an English sentence built by template literal — " +
        "key it, or hand the sink a fact and let a `t()` caller supply the words",
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **The other direction, which is what makes this a ratchet rather than a
   * licence.** An entry with nothing left to find means somebody fixed it and
   * left the exemption behind — and the next real instance in that file would
   * then be forgiven silently.
   */
  it("⛔ every named exemption still has something to find", () => {
    const found = offenders();
    const stale = NOT_YET_KEYED.filter(
      (k) => !found.some((o) => o.startsWith(`${k.path}:`)),
    ).map((k) => `${k.path} (${k.why})`);
    expect(
      stale,
      "these are listed as not-yet-keyed but no longer offend — delete the entry:\n  " +
        stale.join("\n  "),
    ).toEqual([]);
  });
});
