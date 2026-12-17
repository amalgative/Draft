import { CATALOG, type StringKey } from "./catalog";
import { DEFAULT_LANGUAGE, loadedOverlay, type LanguageTag } from "./localeMeta";

/**
 * Getting the catalogue OUT to a translator and back again (spec.md §11.1).
 *
 * ⚠⚠ **Built at 184 keys because it is far cheaper here than at 1,560.** It was
 * ruled on 2026-08-21 that `fr-FR` is shipping, which turns a design probe into
 * a deliverable: the French in `locales.ts` is **mine**, has had no native or
 * professional review, and exists so a translator can REPLACE it rather than
 * bless it. Waiting until the catalogue is complete would mean handing over
 * 1,500 strings of unreviewed machine-adjacent French and asking someone to
 * find the wrong ones.
 *
 * ## Why CSV
 *
 * Every CAT tool imports it, and a translator without one can open it in a spreadsheet program
 * or Sheets. JSON is exact but not openable; XLIFF is what a large agency would
 * ask for and is worth adding **when one does**, not before.
 *
 * ⚠⚠ **The quoting is the whole risk, and this catalogue exercises it**: 12
 * strings contain a comma, 2 contain a double quote, 12 contain non-ASCII, and
 * 20 contain a `{placeholder}`. `exchange.test.ts` round-trips **every real
 * string** rather than a sample, because a hand-rolled CSV writer that is right
 * about 182 of 184 is the shape that ships.
 *
 * ⚠ **A BOM is written on export.** Without it a spreadsheet program reads
 * UTF-8 as Latin-1 and the translator opens their own accents as mojibake —
 * then "fixes" them. It is stripped on import so a file that has been through
 * a spreadsheet program round-trips.
 *
 * ## What comes back is VALIDATED, not trusted
 *
 * A translator cannot be expected to know that `{name}` is load-bearing or that
 * a plural needs both halves. `validateImport` refuses those rather than letting
 * them reach a drafter as `{name}` rendered literally on screen.
 *
 * ⚠⚠ **A translation identical to the canonical is LEGAL and must never be an
 * error.** *Quadrant*, *Insertion*, *Intersection* and *Extension* are the same
 * word in French. This repository learned that by writing the opposite rule
 * first — it is right for the `en-GB` SPELLING overlay and wrong for a real
 * language, where an identical entry means "translated, and it matches".
 *
 * ## ⚠ Import does NOT rewrite `locales.ts`
 *
 * It emits a reviewable overlay block. `locales.ts` carries the reasoning for
 * this whole seam in its comments — the cognate rule, the plural rule, why
 * `offered` exists — and a generator that regenerated the file would delete all
 * of it. The human paste is the point, not an unfinished feature.
 */

/** One row of the exchange file. */
export interface ExchangeRow {
  readonly key: string;
  /** The canonical (en-US) text — context for the translator, never edited. */
  readonly english: string;
  /** What the translator wrote. Empty means "not translated yet". */
  readonly translation: string;
}

/** The `{name}` tokens in a string, as a sorted, de-duplicated list. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
}

/* ── CSV ────────────────────────────────────────────────────────────────── */

const BOM = "﻿";

/** ⚠ RFC 4180: double the quotes, and quote anything that could confuse a reader. */
function quote(field: string): string {
  return `"${field.replace(/"/g, '""')}"`;
}

/**
 * The file a translator receives.
 *
 * ⚠ EVERY field is quoted, not just the ones that need it. A writer that quotes
 * conditionally has two code paths and only one of them is exercised by most
 * strings; this one is exercised by all of them.
 */
export function toCsv(rows: readonly ExchangeRow[]): string {
  const head = ["key", "english", "translation", "placeholders"].map(quote).join(",");
  const body = rows.map((r) =>
    [r.key, r.english, r.translation, placeholdersIn(r.english).join(" ")]
      .map(quote)
      .join(","),
  );
  // ⚠ CRLF, which is what RFC 4180 says and what spreadsheet programs write back.
  return BOM + [head, ...body].join("\r\n") + "\r\n";
}

/**
 * Read a CSV back, however the translator's tool wrote it.
 *
 * ⚠ Hand-written rather than a dependency, and therefore the thing most likely
 * to be subtly wrong — which is why the test round-trips the whole catalogue.
 * It handles quoted fields, doubled quotes inside them, embedded commas, and
 * both line endings. It does NOT handle a newline inside a field, because no
 * string in this catalogue has one; if that changes, this must too.
 */
export function parseCsv(text: string): string[][] {
  const src = text.startsWith(BOM) ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"') {
      quoted = true;
      i++;
      continue;
    }
    if (c === ",") {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (c === "\r" || c === "\n") {
      // ⚠ A blank trailing line is not a row. Spreadsheet programs leave one.
      row.push(field);
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
      field = "";
      i += c === "\r" && src[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += c;
    i++;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

/* ── What to send, and what came back ───────────────────────────────────── */

/**
 * Every catalogue key with its canonical text and whatever the language has now.
 *
 * ⚠ The EXISTING translation is included rather than blanked. A translator
 * reviewing my French needs to see it to correct it, and sending empty cells
 * would throw away the only draft there is.
 */
export function exportRows(tag: LanguageTag): ExchangeRow[] {
  const overlay = (tag === DEFAULT_LANGUAGE ? {} : loadedOverlay(tag)) as Record<
    string,
    string | undefined
  >;
  return (Object.keys(CATALOG) as StringKey[]).sort().map((key) => ({
    key,
    english: CATALOG[key],
    translation: overlay[key] ?? "",
  }));
}

export interface ImportProblem {
  readonly key: string;
  readonly kind: "unknown-key" | "placeholder-mismatch" | "missing-plural-half";
  readonly detail: string;
}

export interface ImportResult {
  /** Accepted translations, ready to be pasted into `locales.ts`. */
  readonly accepted: Record<string, string>;
  /** Keys the file left empty or did not mention. */
  readonly untranslated: string[];
  /** ⚠ Anything here means DO NOT PASTE — see each `kind`. */
  readonly problems: ImportProblem[];
}

/**
 * Check what came back before any of it can reach a drafter.
 *
 * ⚠⚠ `placeholder-mismatch` is the one that matters. A dropped `{name}` renders
 * the brace form literally on screen and a renamed one renders it too — both
 * look like a rendering bug in a language nobody on the team reads, which is
 * precisely the failure this seam exists to avoid.
 */
export function validateImport(rows: readonly string[][]): ImportResult {
  const accepted: Record<string, string> = {};
  const problems: ImportProblem[] = [];
  const seen = new Set<string>();

  for (const [i, row] of rows.entries()) {
    // ⚠ Skip the header by SHAPE rather than by index: a translator who deletes
    // it, or a tool that adds a title line, should not cost the first string.
    if (i === 0 && row[0] === "key") continue;
    const [key, , translation] = [row[0] ?? "", row[1] ?? "", row[2] ?? ""];
    if (!key) continue;
    seen.add(key);
    if (!(key in CATALOG)) {
      problems.push({
        key,
        kind: "unknown-key",
        detail: "names no string in the catalogue — a typo, or a key that has since been removed",
      });
      continue;
    }
    if (translation.trim() === "") continue;

    const want = placeholdersIn(CATALOG[key as StringKey]);
    const got = placeholdersIn(translation);
    if (!placeholdersAgree(key, want, got)) {
      problems.push({
        key,
        kind: "placeholder-mismatch",
        detail: `expected {${want.join("} {")}} — got ${got.length ? `{${got.join("} {")}}` : "none"}`,
      });
      continue;
    }
    // ⚠ NOT rejected when identical to the canonical: for a real language that
    // means "translated, and it matches". See this module's header.
    accepted[key] = translation;
  }

  /**
   * ⚠ A plural needs BOTH halves or the language renders one count in English.
   *
   * ⚠⚠ **Asked over `seen` rather than `accepted`, and that is not a detail.**
   * A key REJECTED above is absent from `accepted`, so checking there reported
   * its twin as missing too — **one wrong rule produced two errors**, and the
   * app's own shipped French came back with five problems from three causes.
   */
  for (const key of Object.keys(accepted)) {
    const m = /^(.*)\.(one|other)$/.exec(key);
    if (!m) continue;
    const twin = `${m[1]}.${m[2] === "one" ? "other" : "one"}`;
    /**
     * ⛔⛔ **A `.one` SUFFIX IS NOT A PLURAL — the CATALOGUE decides.**
     *
     * `vports.echo.one` is *"One viewport. The 3D panes are closed."*, called
     * with a plain `t()`; its siblings are `.two` and `.four`, which are
     * viewport LAYOUTS and not counts. There is no `vports.echo.other` and
     * there should not be. Demanding one told a translator to invent a string
     * the app would never render.
     *
     * **A pair is a pair when the catalogue holds both halves**, which is the
     * same thing `tPlural` looks for at run time.
     */
    if (!(twin in CATALOG)) continue;
    /**
     * ⛔⛔ **A `.one` SUFFIX IS NOT A PLURAL — the CATALOGUE decides.**
     *
     * `vports.echo.one` is *"One viewport. The 3D panes are closed."*, called
     * with a plain `t()`; its siblings are `.two` and `.four`, which are
     * viewport LAYOUTS and not counts. There is no `vports.echo.other` and
     * there should not be. Demanding one told a translator to invent a string
     * the app would never render.
     *
     * **A pair is a pair when the catalogue holds both halves**, which is the
     * same thing `tPlural` looks for at run time.
     */
    if (!seen.has(twin)) {
      problems.push({
        key,
        kind: "missing-plural-half",
        detail: `${twin} is missing — a plural translated on one side renders the other in English`,
      });
    }
  }

  const untranslated = (Object.keys(CATALOG) as string[])
    .filter((k) => !(k in accepted))
    .sort();
  return { accepted, untranslated, problems };
}

/**
 * ⚠⚠⚠ **A `.one` FORM MAY DROP THE COUNT, and demanding it teaches worse
 * translation.**
 *
 * At one, a `{count}` is definitionally `1`, so the natural sentence names the
 * thing instead of counting it: French *"l'unique objet du dessin"* and *"la
 * seule feuille existante"* against English *"all {count} object"*. **Both are
 * strings this app already ships**, and an exact-set check called both of them
 * errors.
 *
 * ⚠ So on a `.one` key the translation may use FEWER placeholders — never
 * different ones, and never extra: a placeholder the canonical does not have
 * renders its own braces on screen, which is the fault this check exists for.
 * Every other key still needs the exact set.
 *
 * > The header below says a placeholder mismatch *"is the one that matters"*.
 * > That is exactly why it must not cry wolf — a validator that rejects the
 * > app's own baseline is one a translator learns to ignore.
 */
function placeholdersAgree(key: string, want: string[], got: string[]): boolean {
  if (want.join(" ") === got.join(" ")) return true;
  if (!key.endsWith(".one")) return false;
  return got.every((p) => want.includes(p));
}

/**
 * The accepted translations as a `locales.ts` overlay block, for pasting.
 *
 * ⚠ Emitted rather than written. See this module's header: `locales.ts` carries
 * the reasoning for the whole seam in its comments and a generator would delete
 * it.
 */
export function toOverlayBlock(accepted: Record<string, string>): string {
  return Object.keys(accepted)
    .sort()
    .map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(accepted[k])},`)
    .join("\n");
}
