import type { Drawing } from "./drawing";

/**
 * §13.4's ETRANSMIT — the files a drawing needs besides itself.
 *
 * ## ⚠⚠ THE REPORT HALF, WHICH STANDS WITHOUT THE PACKAGE HALF
 *
 * A drafter who types `ETRANSMIT` wants a ZIP, and this is not one — **it does
 * not take the name off the absent list and must not be described as though it
 * did.** What it answers is the question that burns people: *"this drawing
 * depends on four files and one of them cannot be found."*
 *
 * ⚠ There is a real witness for both halves in one file: `basement.dwg`
 * references a masonry drawing by relative path, **and that file is not in the
 * corpus.** So the dependency case and the missing-dependency case are the same
 * drawing.
 *
 * ## ⚠ NOTHING IS RESOLVED HERE, AND THAT IS DELIBERATE
 *
 * This reports the path **as the drawing states it** and whether the drawing
 * already knows it failed. **It does not touch the filesystem** — a pure query
 * over the model is testable without a disk, and the one thing that would need
 * a disk (does the path exist *now*) is the packager's question rather than
 * this one's.
 */
export type DependencyKind = "xref" | "image" | "underlay";

export interface Dependency {
  kind: DependencyKind;
  /** The path exactly as the drawing states it, separators and all. */
  path: string;
  /**
   * ⚠ **Only `xref` can say this**, because only `XrefSource` carries a status
   * the attach path sets. An image or underlay whose file has gone is not
   * distinguishable here from one that is fine — **stated rather than papered
   * over with a default of "found"**, which would be a claim this cannot make.
   */
  resolved: boolean | undefined;
  /** The read error, verbatim, when the drawing recorded one. */
  problem?: string;
  /** How many places in the drawing use it. */
  uses: number;
}

/**
 * Every file this drawing depends on, deduplicated by kind and path.
 *
 * ⚠⚠ **Deduplicated, and `uses` carries the count** — for `imageDefs`' own
 * reason: ten placements of one scan are **one file and one repair**. A list
 * that repeated the path ten times would tell a drafter to go and find ten
 * things.
 */
export function drawingDependencies(drawing: Drawing): Dependency[] {
  const byKey = new Map<string, Dependency>();
  const add = (
    kind: DependencyKind,
    path: string,
    resolved: boolean | undefined,
    problem?: string,
  ): void => {
    if (!path) return;
    const key = `${kind} ${path}`;
    const seen = byKey.get(key);
    if (seen) {
      seen.uses++;
      // ⚠ One unresolved use makes the whole entry unresolved: a drafter needs
      // to know the file is missing, not that it was found somewhere else.
      if (resolved === false) {
        seen.resolved = false;
        seen.problem ??= problem;
      }
      return;
    }
    byKey.set(key, { kind, path, resolved, ...(problem ? { problem } : {}), uses: 1 });
  };

  for (const block of drawing.blocks()) {
    const source = block.source;
    if (source) add("xref", source.path, source.status === "loaded", source.problem);
  }
  for (const def of drawing.imageDefs()) add("image", def.path, undefined);
  /**
   * ⚠ Underlays are ENTITIES rather than table records, so they are found by
   * walking — and every space, because an underlay traced inside a block is
   * still a file the recipient needs.
   */
  const spaces = [
    [...drawing.modelSpace().all()],
    ...drawing.blocks().map((b) => b.entities),
    ...drawing.layouts().map((l) => [...l.space.all()]),
  ];
  for (const space of spaces) {
    for (const e of space) {
      if (e.type === "underlay") add("underlay", e.source.path, undefined);
    }
  }
  return [...byKey.values()];
}

/**
 * ⚠⚠ **TWO OF `6200-004`'s FIVE REFERENCES USE ABSOLUTE PATHS**, measured:
 *
 * ```
 * P:\fenwick\architecture\A200-PLAN-FENWICK.dwg
 * P:\fenwick\architecture\07 shops\3500 rammed earth\3500-001 RE.dwg
 * ```
 *
 * **They will not resolve on any machine but that office's, mapped drive and
 * all** — and **packaging cannot fix a path baked into the file.** So an
 * ETRANSMIT that *reports* this is more useful than one that only zips: the
 * recipient's copy will fail to find them wherever it is unpacked.
 *
 * ⚠ Not implemented — this is the finding, logged where the packager will meet
 * it rather than in a message that is read once.
 */

/** The ones the drawing already knows it could not find. */
export const missingDependencies = (deps: readonly Dependency[]): Dependency[] =>
  deps.filter((d) => d.resolved === false);
