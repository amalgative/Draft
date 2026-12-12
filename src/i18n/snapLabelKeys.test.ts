import { afterEach, describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { LANGUAGES, type LanguageTag } from "./locales";
import { resetLanguageSource, setLanguageSource, t } from "./t";
import type { SnapKind } from "../engine/snap/snap";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **THE PATCH FOR `snap.`'s ENTRY IN `i18n.test.ts`'s `TEMPLATED` LIST, and
 * it was the only entry on that list with no patch at all.**
 *
 * That list exempts a prefix from the orphan sweep, and its own header says
 * *"every entry here is a hole in this guard"* — so each is paired with a check
 * that the keys behind it exist and match the union they are built from. Swept
 * on 2026-09-05, the ten entries came out: seven derived correctly,
 * `entity.type.` fixed the day before, `generated.verb.` hand-written and
 * unguarded, and **`snap.` with nothing checking it in either direction.**
 *
 * `snapLabel()` is `t(\`snap.${kind}.label\`)` with **no fallback**, and
 * `snapCatalog.ts` resolves `snap.${kind}.hint` the same way. So a kind without
 * a key does not degrade to English or to a blank — it renders `snap.foo.label`
 * onto the marker under the cursor. `isometric.ts` records that happening once
 * already: *"raw token, so a French drafter read `isoplan left`"*.
 *
 * ## ⚠ It was COMPLETE when this was written, and that is not the point
 *
 * All fourteen kinds had both keys on 2026-09-05. Nothing enforced it. The
 * mitigation was real — `SnapKind` is `Record`-typed in `SnapSettings`,
 * `PRIORITY`, `SNAP_CATALOG` and `SnapDiagram`, so a new kind forces four or
 * five edits and a developer would probably notice the label among them. **That
 * is exactly what `entity.type.` had**, and §5.14's REGION shipped a raw key to
 * drafters in both languages for a day regardless.
 *
 * ## The shape, borrowed rather than invented
 *
 * `satisfies Record<SnapKind, true>` makes the COMPILER enumerate the union, so
 * a fifteenth kind fails `tsc` before any test runs. That is `graph.kind.`'s
 * check in `nodeGraph.test.ts` — the one entry on the `TEMPLATED` list that was
 * hand-written and safe, because the hand-writing is compiler-checked.
 */
const SNAP_SET = {
  endpoint: true,
  midpoint: true,
  center: true,
  quadrant: true,
  node: true,
  insert: true,
  intersection: true,
  apparent: true,
  perpendicular: true,
  tangent: true,
  extension: true,
  gcenter: true,
  parallel: true,
  nearest: true,
} satisfies Record<SnapKind, true>;

const KINDS = Object.keys(SNAP_SET) as SnapKind[];

/**
 * ⚠ `snap.none.label` is NOT a `SnapKind` and is not a stray.
 *
 * It labels the "None" entry in the override menu — `snapOverride.ts` resolves
 * it directly rather than through `snapLabel()`, because "no snap" is a choice
 * the drafter makes and not a kind the engine can find. Named here so the stray
 * check below can be exact rather than approximate: a prefix count is 15 against
 * a union of 14, and without this line that difference reads as a defect.
 */
const NOT_A_KIND = ["snap.none.label"];

describe("⚠⚠ every snap kind has a label and a hint, in every language", () => {
  it("the list here IS the union — a new kind fails tsc before it ships", () => {
    // The compile-time half. If `SnapKind` gains a member, `SNAP_SET` stops
    // satisfying the record and tsc says so; this ties `KINDS` to that object.
    expect(KINDS.length).toBeGreaterThan(0);
    expect(Object.keys(SNAP_SET).sort()).toEqual([...KINDS].sort());
  });

  it("the catalogue holds a label for every kind, and none for a non-kind", () => {
    const labels = Object.keys(CATALOG).filter((k) => k.startsWith("snap.") && k.endsWith(".label"));
    const want = [...KINDS.map((k) => `snap.${k}.label`), ...NOT_A_KIND];
    expect(labels.sort()).toEqual(want.sort());
  });

  it("the catalogue holds a hint for every kind", () => {
    // ⚠ Hints are templated too — `snapCatalog.ts` resolves `snap.${kind}.hint`
    // — so the same prefix exempts them and the same gap applied.
    const hints = Object.keys(CATALOG).filter((k) => k.startsWith("snap.") && k.endsWith(".hint"));
    expect(hints.sort()).toEqual(KINDS.map((k) => `snap.${k}.hint`).sort());
  });

  /**
   * ⚠ The failure this actually prevents. A missing key does not throw and does
   * not blank — `t()` hands back the key itself, which then goes on the screen.
   * Checked per language because a key present in English and missing in French
   * renders English words to one drafter and `snap.tangent.label` to the other.
   *
   * ⚠ **EIGHT ROWS, THREE REVIEWED-OR-CHOSEN-TO-SHIP — do not read the row
   * count as coverage.** All eight are offered since 2026-10-02, but de-DE,
   * es-ES, it-IT, nl-NL and pt-BR are machine-drafted PREVIEWS nobody who
   * speaks them has read (`previewBecause` in `locales.ts`). A key one of them
   * lacked would pass here by falling back to English — the coverage gate is
   * what refuses that now they are offered. That is the correct outcome for
   * THIS property — *"a drafter never sees a raw key"*, and English is an
   * answer where `snap.tangent.label` is not — but a reader counting green rows
   * would conclude there are eight finished translations and there are three.
   *
   * ⚠ Iterating all eight rather than the offered three is deliberate: it
   * exercises the FALLBACK CHAIN, which is the thing that fails when the English
   * key is the one missing. Verified by removing `snap.tangent.label` from the
   * catalogue: seven of the eight fail and **fr-FR passes**, because French
   * carries its own translation and needs no fallback.
   */
  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s resolves every label and hint", (tag) => {
    setLanguageSource(() => tag);
    const raw: string[] = [];
    for (const kind of KINDS) {
      for (const suffix of ["label", "hint"] as const) {
        const key = `snap.${kind}.${suffix}` as keyof typeof CATALOG;
        const got = t(key);
        if (!got || got === key || got.startsWith("snap.")) raw.push(key);
      }
    }
    expect(raw, "these rendered their own key onto the snap marker").toEqual([]);
  });
});
