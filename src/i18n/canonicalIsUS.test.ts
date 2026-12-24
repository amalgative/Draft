import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { sourceLiterals } from "./sourceScan";

/**
 * ⚠⚠ **CANONICAL ENGLISH IS US — a ruling, reaffirmed 2026-08-21.**
 *
 * British spelling belongs in the **`en-GB` overlay**, never in the canonical
 * text. This guard exists because the codebase had drifted the other way and
 * nobody knew how far:
 *
 * > Both handoff files said *"the canonical spelling is BRITISH in two places"*.
 * > **Measured: ~105 rendered strings, 5 of them typed keywords.** The count had
 * > never been taken — it was inferred from the two that happened to be noticed.
 *
 * That mattered beyond tidiness. The catalogue is US and Draft's prose was
 * British, so **every migration slice silently flipped English text** as it
 * moved a string into `catalog.ts`; and for a typed KEYWORD there is no overlay
 * to put it back, so `Colour` → `Color` changed what a drafter types.
 *
 * ## ⚠ What is deliberately NOT covered, and why
 *
 * | | |
 * |---|---|
 * | `src/ui/common/` | pinned byte-identical by `plotDrift`/`chooserDrift` — a **three-repo** change. `PlotOffsetControls.tsx` still renders *"Centred on the paper"* two lines under *"Center the plot"* |
 * | `src/licensing/` | **VENDORED** from `amalgative-support/licence`; the fix is upstream |
 * | `src/generated/` | generated — fix the generator |
 * | `src/i18n/locales.ts` | the `en-GB` overlay is British ON PURPOSE; that is the entire point of it |
 * | COMMENTS | stripped before matching. This repo asks for the old code to be written down, and a guard that read prose as code has tripped on that twice already |
 * | `*.test.ts` | an `it("sets the line colour…")` is DEVELOPER prose, not something a drafter reads. ⚠ A test that ASSERTS a British string is caught anyway — by failing, which is stronger than this guard |
 * | **identity tokens** | `RIBBON_ALIGNMENTS` holds `"centre"` because drafters have it in `settings.json` and `tokens.css` styles `.align-centre`; `className` values must match the stylesheet. **Stored tokens are not prose** |
 *
 * ⚠ The conversion sweep covered STRING literals only, and **two tests survived
 * it holding `/licence terms are not settled/`** — the same word, one character
 * of syntax away from being found. They were caught by those tests FAILING,
 * which is why regex literals are not matched here; see `sourceLiterals`.
 */
/**
 * ⚠⚠ **`metres` WAS A STANDALONE WORD AND THE BRITISH ONES ARE SUFFIXES.**
 *
 * `\bmetres\b` cannot match inside *milli**metres***: the character before
 * `metres` is a word character, so there is no boundary there. On 2026-08-27
 * that let **three CANONICAL catalogue strings** through —
 * `dim.validate.lineweight`, `style.validate.weightWord` and
 * `prop.validate.lineweight` all read *"a width in millimetres"* — plus two
 * shipped-template summaries and the New Drawing dialog's unit list. **The
 * canonical was British in the one place this guard exists to keep US, and it
 * had been since those strings were written.**
 *
 * ⚠⚠ **AND `centring` IS THE SAME FAULT IN A DIFFERENT WORD FAMILY, found
 * 2026-08-28.** The list held `centre`, `centres` and `centred` and stopped
 * there, so *"**Centring** decides the offset"* — a plot-dialog tooltip that
 * had been a literal in a gated file and was keyed that day — passed while
 * *"**Centred** on the paper"*, two fields away, was caught. **A word list is
 * only as good as its INFLECTIONS; check every entry against the forms this
 * repo actually writes**, which is the lesson `metres` already taught once.
 *
 * ⚠ `[a-z]*metres?` rather than a list of prefixes: milli, centi, kilo and
 * whatever comes next. It cannot reach *perimeter*, *parameter* or *diameter*,
 * which contain no `metre`.
 */
const BRITISH =
  /\b(colour|colours|coloured|centre|centres|centred|centring|licence|favourite|favourites|[a-z]*metres?|customise|organise|recognise|behaviour)\b/i;

/** ⚠ Identity tokens and stylesheet hooks — stored or matched, never read as prose. */
const ALLOWED = [
  /**
   * ⚠⚠ **The SINGULAR of a British unit NAME is a lookup key's value, not
   * prose.** `plotModelText.ts` maps a unit the host supplied to its singular so
   * a length agrees in number — and a drawing whose base unit is *millimetres*
   * must read "1 millimetre", not "1 millimeter" and not "1 millimetres". The
   * US spellings sit in the same map for the same reason. **Both are data about
   * strings a host chose; neither is a sentence this app wrote.**
   *
   * ⚠ It became visible on 2026-08-28 by MOVING FILE, not by changing: the map
   * lived in `ui/common/`, which is on this guard's SKIP list. *Migrating a
   * string moves its guards* — and so does migrating the file around it.
   */
  '"millimetre"',
  '"centimetre"',
  '"metre"',
  /**
   * ⚠⚠ **TWO call sites, and the second is DRAWN ON SCREEN.**
   *
   * - `RIBBON_ALIGNMENTS` — persisted in `settings.json`, an identity token.
   * - `nodeTypes.ts` — `point("centre")`, four times. It is the wire key
   *   (`wire.to.socket`), so renaming breaks saved graphs, **and
   *   `GraphPane.tsx` draws it with `ctx.fillText(s.name, …)`.**
   *
   * ⚠⚠ **So this exemption, written for a stored token, silently covers British
   * text a drafter reads** — untranslated as well as un-Americanised, because a
   * socket label never passes through the catalogue at all. *A justified skip
   * stops being re-asked.*
   *
   * ⚠ Left exempt rather than failed: the fix is a display/identity split in
   * §17.7, not a spelling change, and a rename alone would break every saved
   * graph. Recorded 2026-09-06, when repairing this guard's scanner made the
   * node-socket half visible for the first time.
   */
  '"centre"',
  /**
   * ⚠⚠ **A KEY NAME, not a string a drafter reads.** `interface.align.centre`
   * mirrors the stored token `centre` above, the way every option key in this
   * catalogue mirrors the value it names — and its VALUE is `Center`, US, which
   * is the thing this guard exists to enforce.
   *
   * ⚠ It is listed rather than pattern-exempted because "ignore key names" would
   * be a large hole: a key name is a string literal like any other, and the
   * three `dim.validate.*` British sentences this guard caught in 2026-08-27
   * were found precisely because it does not skip them.
   */
  '"interface.align.centre"',
  "gizmo-centre", // a CSS class in tokens.css
  "align-centre", // a CSS class in tokens.css
  '"cecolour"', // an ALIAS: both spellings are accepted on purpose
  '"colour"', // ditto, in the same alias array
  '"licence"', // ditto, EULA aliases
  /**
   * ⚠⚠ **AN ISO 10303-41 ENUMERATION, not a word.** `stepExport.ts` writes
   * `SI_UNIT(.MILLI.,.METRE.)` — the part 21 token for the SI base unit of
   * length, spelled by the STANDARD and read by a parser. It is the same
   * category as the stored unit keys above: **data about strings somebody else
   * chose, never a sentence this app wrote.**
   *
   * ⚠ Spelling it `.METER.` would produce a file every STEP reader refuses,
   * including Draft's own — so there is no US form of it to prefer.
   *
   * ⚠ The entry is BARE, so it matches as a substring, and it carries both
   * dots: `.METRE.` with its delimiters is a part 21 enumeration and nothing
   * else. `millimetres` in an English sentence is untouched by it.
   */
  ".METRE.",
  /**
   * ⚠⚠ **THE SAME TOKEN AS ABOVE, IN THE READER'S SPELLING — and the entry
   * above could not match it.** `.METRE.` carries its part 21 delimiters
   * because a WRITER emits them. A READER never sees them: the kernel's
   * tokeniser strips the dots, so `ifcImport.ts` compares against the enum
   * `METRE` bare, and the delimited exemption slid straight past it.
   *
   * ⚠ One concept, two lexical forms, and the exemption knew only the form the
   * export side happens to use. The guard was right to fire — a bare `METRE` in
   * this codebase really could be British prose — and the fix is a second
   * narrow entry rather than a wider pattern.
   *
   * ⚠ **QUOTED, so it matches the literal and not the word.** `"METRE"` with
   * its quotation marks is a string constant; `metre` inside an English
   * sentence, or `millimetres` anywhere, is untouched by it.
   */
  '"METRE"',
  /**
   * ⚠⚠ **A DRAWING'S OWN WORDS, PINNED BY THE REFERENCE APPLICATION'S BYTES, not
   * a string Draft shows.** `io/__fixtures__/dwgSample.ts` builds the drawing
   * behind `samples/draft-written-AC1032.dwg`, and one of its texts reads
   * `CENTRED`. The reference application's re-save of that sample holds the TEXT
   * at handle 50 byte for byte (`dwgRefappResave.test.ts`), so respelling it
   * would break the oracle and change nothing a drafter reads. It became visible
   * on 2026-09-23 by MOVING FILE: the drawing lived in `dwgExport.test.ts`, which
   * this guard skips.
   *
   * ⚠ QUOTED, so only that exact literal is exempt.
   */
  '"CENTRED"',
  // Node graph text-format wire-key argument for existing `point("centre")` sockets in `nodeTypes.ts` (`circle`, `rotate`).
  "centre:",
];

const SKIP = ["common", "licensing", "generated", "overlays"];

/**
 * ⚠⚠ **This file held the THIRD copy of the broken stripper, and `sourceScan.ts`
 * says there were two.** Its header names the shortcut —
 * `/^[ \t]*\/\/.*$/gm`, which only removes a `//` comment that STARTS a line —
 * records that it was fixed for `parenthesisedPlural` and `validate:`, and this
 * guard sat beside them in the same directory with its own local copy.
 *
 * ⚠ Found 2026-09-06 when `io/convert/dwg.ts` gained
 * `bits.rc(); // §20.4.5's second version byte`. The trailing comment survived
 * stripping, its apostrophe opened a string that never closed, and everything
 * to the next apostrophe was read as ONE literal.
 *
 * ⚠⚠ **The false positive is not the damage.** A span read as one giant string
 * contains real string literals that are then never scanned at all. This guard
 * has been reporting clean over source it could not see, and nothing failed —
 * which is exactly what `sourceScan.ts` warns a desynchronised scanner does.
 */

const walk = (dir: URL): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? SKIP.includes(e.name)
          ? []
          : walk(new URL(`${e.name}/`, dir))
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") && e.name !== "locales.ts"
          ? [{ path: `${dir.pathname.split("/src/")[1] ?? ""}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

/**
 * ⚠⚠ **Regex literals are deliberately NOT scanned**, and `sourceLiterals`
 * returns strings and templates only. A `/.../` matcher cannot be told from
 * DIVISION without parsing, and when this guard tried, it flagged
 * `(q.y - r.centre.y) / r.reach` in `loft.ts` as a regex containing "centre".
 * Regex spellings in tests are caught by the SUITE failing instead, which is
 * how `/licence terms are not settled/` was found.
 *
 * ⚠ `${...}` is stripped from a template before matching — the inside of an
 * interpolation is CODE. `${c.licence}` is a property name, not prose, and the
 * sweep that renamed it broke the build until it was put back.
 */
const proseOf = (lit: string): string => lit.replace(/\$\{[^}]*\}/g, "");

/**
 * ⚠⚠ **A quoted entry means the WHOLE literal; a bare one means a substring.**
 *
 * `sourceLiterals` returns a literal's CONTENT, without its delimiters — so the
 * quotes that used to do this work by accident now have to do it on purpose.
 * `'"centre"'` must exempt the token `centre` and NOT a sentence containing the
 * word, which is the distinction the old `lit.includes(a)` preserved only
 * because `lit` still carried its quotes.
 *
 * ⚠ Getting this wrong reads as a pile of new findings rather than as a bug: it
 * reported nine offenders that were all already exempt.
 */
const allows = (lit: string): boolean =>
  ALLOWED.some((a) =>
    a.startsWith('"') && a.endsWith('"') ? lit === a.slice(1, -1) : lit.includes(a),
  );

describe("⚠⚠ canonical English is US — British belongs in the en-GB overlay", () => {
  const files = walk(new URL("../", import.meta.url));

  it("covers something, so this cannot pass vacuously", () => {
    expect(files.length).toBeGreaterThan(200);
    // ⚠ And the matcher really does match — a guard whose regex is wrong reads
    // exactly like a clean codebase.
    expect(BRITISH.test("the layer colour")).toBe(true);
    // ⚠ The suffix form, which the standalone `metres` could not reach.
    expect(BRITISH.test("a width in millimetres")).toBe(true);
    expect(BRITISH.test("Centimetres")).toBe(true);
    // ⚠ The `-ing` form. It slipped the list until 2026-08-28.
    expect(BRITISH.test("Centring decides the offset")).toBe(true);
    // ⚠ And it must NOT reach these — no `metre` in any of them.
    expect(BRITISH.test("the perimeter of the hatch")).toBe(false);
    expect(BRITISH.test("a parameter of the solid")).toBe(false);
    expect(BRITISH.test("the circle diameter")).toBe(false);
    // ⛔ US spellings of the two forms above must NOT be flagged.
    expect(BRITISH.test("Centering decides the offset")).toBe(false);
    expect(BRITISH.test("Centered on the paper")).toBe(false);
    expect(BRITISH.test("the layer color")).toBe(false);
    // ⚠⚠ And the exemptions still mean what their quoting says. A quoted entry
    // is the WHOLE literal; a bare one is a substring. Collapsing the two would
    // exempt every sentence containing the word.
    expect(allows("centre")).toBe(true);
    expect(allows("the centre of the circle")).toBe(false);
    expect(allows("gizmo-centre is the hook")).toBe(true);
  });

  /**
   * ⚠⚠ **THE CASE THAT PROVES THE SCANNER, and the reason this guard imports
   * one rather than stripping comments itself.**
   *
   * Until 2026-09-06 this file carried its own `/^[ \t]*\/\/.*$/gm` — the
   * shortcut `sourceScan.ts` exists to replace, which leaves a TRAILING `//`
   * comment in place. An apostrophe in such a comment opened a string that
   * never closed, and every literal after it, for the rest of the file, was
   * swallowed into one span and never scanned.
   *
   * ⚠ **A guard that cannot see reads exactly like a codebase that is clean.**
   * Reintroducing the shortcut has to fail HERE and say so, rather than quietly
   * stop finding things.
   *
   * ⚠⚠ **The first version of this case did not discriminate, and it took a
   * probe to find that out.** It used ONE trailing apostrophe — but an
   * unterminated `'` simply makes the alternation fail at that position and the
   * scanner moves on, so the old stripper passed it too. **A second trailing
   * apostrophe is what closes the fake span**, and only then does the damage
   * appear: every literal between the two collapses into one blob, and the
   * exempt `"centre"` inside it exempts the whole thing. `the layer colour` is
   * then never reported at all.
   *
   * ⚠ *A guard written from the DESCRIPTION of a failure is often inert.* This
   * one was, until it was run against the old implementation and seen to pass.
   */
  it("keeps literals separate across TWO trailing comments holding apostrophes", () => {
    const src = [
      "bits.rc(); // \u00a720.4.5's second version byte",
      'const align = "centre";',
      'const msg = "the layer colour";',
      "bits.bs(); // the string stream's own order",
    ].join("\n");

    const seen = sourceLiterals(src).map((l) => l.text);
    expect(seen, "the scanner has collapsed the span between two apostrophes").toEqual([
      "centre",
      "the layer colour",
      // ⚠ The comments are comments, so neither contributes a literal.
    ]);
    // ⚠⚠ And the British one survives the exemption, which is the half that
    // actually failed: the old blob was exempted WHOLESALE by the "centre"
    // sitting inside it.
    const flagged = seen.filter((lit) => BRITISH.test(proseOf(lit)) && !allows(lit));
    expect(flagged).toEqual(["the layer colour"]);
  });

  it("no canonical string, template or REGEX holds a British spelling", () => {
    const offenders: string[] = [];
    for (const f of files) {
      for (const { text: lit } of sourceLiterals(f.text)) {
        if (!BRITISH.test(proseOf(lit))) continue;
        if (allows(lit)) continue;
        offenders.push(`${f.path}  ${lit.slice(0, 70)}`);
      }
    }
    expect(offenders, "these render British text in the canonical — US, with en-GB as the overlay").toEqual(
      [],
    );
  });
});
