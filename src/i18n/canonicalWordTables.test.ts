import { describe, expect, it } from "vitest";
import { codeWithoutComments } from "./sourceScan";

/**
 * ⛔⛔ **AN ENGLISH WORD TABLE SUBSTITUTED INTO A TRANSLATED SENTENCE.**
 *
 * The frame is keyed and the filling is not, so the sentence reads
 * *"Accrochage verrouillé sur Endpoint"* — French around an English noun. It is
 * the shape that produced `SnapDiagram`'s `aria-label` (an interpolated raw
 * `SnapKind`, fixed 2026-09-09) and it is invisible to every other instrument
 * here: the census reads LITERALS and this is a table read; `proseInTemplates`
 * reads template literals and this is a `t()` call; `literalRenderedAttrs`
 * reads attributes and this is an argument.
 *
 * ⚠⚠ **But roughly half of these are CORRECT, and that is why this is a guard
 * rather than a sweep.** A table read here is one of exactly two things:
 *
 * - **display**, and then it must be wrapped — `t(DOCK_NAME[next])`;
 * - **canonical**, because the drafter TYPES it and the code PARSES IT BACK.
 *   `STYLE_LABEL[s] === chosen` is a round trip; translating it would make the
 *   word a drafter typed stop matching the word the parser wants. That defect
 *   has a name here already: *"Translations keep canonical keywords."*
 *
 * **Nothing checked which of the two any given site was.** The decision lived in
 * a comment beside each one, and a comment is not a guard — this repository has
 * shipped that lesson twice. So the canonical ones are NAMED below, with the
 * reason, and anything else must wrap.
 *
 * ## ⚠ What this cannot see, stated rather than discovered later
 *
 * - **Bare identifiers.** `{name: which}` is a macro's own name — data, not a
 *   word — and `{kind: k}` might be an enum leaking. The two are
 *   indistinguishable at this level, so neither is judged.
 * - **Nested braces in a value.** The params object is matched with a
 *   brace-free pattern, so `t("k", { a: f({ x: 1 }) })` is skipped rather than
 *   misread.
 * - **Whether the CANONICAL claim is true.** That a table is parsed back is
 *   asserted by its own file's tests, not here.
 */

const RAW: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

function sources(): { path: string; text: string }[] {
  return Object.entries(RAW)
    .filter(([p]) => !/\.test\.tsx?$/.test(p))
    .filter(([p]) => !p.includes("licensing/core/"))
    .map(([p, text]) => ({ path: p.replace(/^\.\.\//, "src/"), text: codeWithoutComments(text) }));
}

/** A table whose values are WORDS: the thing a drafter would read. */
const TABLE = /\b([A-Z][A-Z0-9_]*(?:LABELS?|NAMES?|KEYWORDS?|WORDS?|TEXTS?))\s*\[/;

/**
 * **Tables that are CANONICAL on purpose — the drafter types them and the code
 * parses them back.** Each is here because translating it would break a round
 * trip, not because translating it looked hard.
 */
const CANONICAL: readonly { table: string; why: string }[] = [
  { table: "STYLE_LABEL", why: "PDMODE's typed keyword; matched back by `STYLE_LABEL[s] === chosen`" },
  { table: "LENGTH_KEYWORD", why: "inverted into LENGTH_KEYWORDS for parsing" },
  { table: "ANGLE_KEYWORD", why: "inverted into ANGLE_KEYWORDS for parsing" },
  { table: "BASE_KEYWORD", why: "inverted into BASE_KEYWORDS for parsing" },
  { table: "VERSION_NAME", why: "DXF release tokens — R12, R2000 — product names CAD programs do not translate" },
  { table: "UCS_AXIS_LABEL", why: "X / Y / Z — axis letters, canonical in every language" },
  { table: "INK_KEYWORD", why: "PLOT's typed ink keywords — Color, Gray, Monochrome — read back by the keyword list and their first letter" },
  { table: "QUADRANT_KEYWORD", why: "PLOT Pane's typed pane keywords — TopLeft … BottomRight — matched back against the same table" },
];
const canonicalNames = new Set(CANONICAL.map((c) => c.table));

/** Every `{ key: VALUE }` substituted into a `t()` / `tPlural()` frame. */
function substitutions(): { path: string; line: number; table: string; text: string }[] {
  const out: { path: string; line: number; table: string; text: string }[] = [];
  for (const f of sources()) {
    for (const m of f.text.matchAll(/\bt(?:Plural)?\(\s*[`"'][^`"']+[`"'][^{)]*\{([^{}]*)\}/g)) {
      for (const pair of m[1].split(",")) {
        const at = pair.indexOf(":");
        if (at < 0) continue;
        const value = pair.slice(at + 1);
        const table = TABLE.exec(value)?.[1];
        if (!table) continue;
        out.push({
          path: f.path,
          line: f.text.slice(0, m.index!).split("\n").length,
          table,
          text: pair.trim(),
        });
      }
    }
  }
  return out;
}

/** ⚠ Wrapped means the READ itself resolves: `t(DOCK_NAME[x])`, not `t("k", …)`. */
const wrapped = (text: string): boolean => /:\s*t(?:Plural)?\s*\(/.test(text);

describe("⛔ a word table in a translated sentence is wrapped, or canonical by name", () => {
  it("⚠⚠ the scan finds real sites — otherwise this passes by finding nothing", () => {
    // Non-vacuity, and not a bare count: these two are the known ends of the
    // range — one wrapped, one canonical — so a scan that stopped seeing either
    // shape fails here rather than reading green.
    const all = substitutions();
    expect(sources().length).toBeGreaterThan(200);
    expect(all.length).toBeGreaterThan(8);
    expect(all.some((s) => s.table === "DOCK_NAME" && wrapped(s.text))).toBe(true);
    expect(all.some((s) => s.table === "LENGTH_KEYWORD" && !wrapped(s.text))).toBe(true);
  }, 60_000); // ⚠ scans every source file; measured 2951ms, so the 5s DEFAULT left 1.69x and the suite went red when ONE unrelated test file was added. See arrangementLongSegment.test.ts's commit.

  it("⛔⛔ every unwrapped table read is a NAMED canonical one", () => {
    const bad = substitutions()
      .filter((s) => !wrapped(s.text) && !canonicalNames.has(s.table))
      .map((s) => `${s.path}:${s.line}  ${s.text}`);
    expect(
      bad,
      "an English word table is being substituted into a translated sentence. Either wrap the " +
        "read — `t(TABLE[x])` — or, if the drafter TYPES it and the code parses it back, add it " +
        "to CANONICAL above with that reason:\n  " + bad.join("\n  "),
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **The other direction, which stops the list becoming a licence.** An
   * entry nothing uses any more means the site was changed and the exemption was
   * left behind — and the next real instance in that table would be forgiven.
   */
  it("⛔ every CANONICAL entry is still used unwrapped somewhere", () => {
    const used = new Set(substitutions().filter((s) => !wrapped(s.text)).map((s) => s.table));
    const stale = CANONICAL.filter((c) => !used.has(c.table)).map((c) => `${c.table} (${c.why})`);
    expect(stale, "listed as canonical but no longer substituted — delete the entry:\n  " + stale.join("\n  ")).toEqual([]);
  });

  /** ⚠⚠ Teeth: the detector must still see the shape it was built for. */
  it("⚠ the detector catches an unwrapped read and passes a wrapped one", () => {
    const bare = 't("ortho3d.echo.lockedTo", { axis: SNAP_LABEL[k] })';
    const ok = 't("ortho3d.echo.lockedTo", { axis: t(SNAP_LABEL[k]) })';
    const params = (s: string) => /\{([^{}]*)\}/.exec(s)![1];
    expect(TABLE.test(params(bare))).toBe(true);
    expect(wrapped(params(bare))).toBe(false);
    expect(wrapped(params(ok))).toBe(true);
    // ⚠ And it does NOT fire on a value that is not a word table.
    expect(TABLE.test('{ path: file.path }')).toBe(false);
    expect(TABLE.test('{ n: COUNT[i] }')).toBe(false);
  });
});
