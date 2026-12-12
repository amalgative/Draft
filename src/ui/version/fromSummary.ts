import { versionGraph, type VersionGraph } from "./versionGraph";

/** What `amdr_version_summary` answers with, read without opening the drawing. */
export interface VersionSummaryDto {
  branch: string;
  branches: string[];
  marks: [string, number, number][];
  branchRecords: { name: string; from: string | null; forkAt: number }[];
  allMarks: [string, number, number, string][];
}

/**
 * A drawing's history, from a summary read off disk.
 *
 * ⚠⚠ **The SECOND adapter into one layout** — `graphOfLog` is the first. The
 * History panel has a live `VersionLog`; the chooser has four columns out of
 * SQLite and no drawing open. Two translations, ONE `versionGraph` and ONE
 * `VersionGraphView`. The alternative — a tree drawn separately for the chooser —
 * is what `plotSheet.ts` exists to stop being repeated: a second copy would not
 * fail, it would drift, and the half nobody re-reads is this one.
 *
 * ⚠ **No branch LENGTHS, and that is honest rather than missing.** The summary
 * is read without opening the drawing — that is the whole point, since a chooser
 * runs this as the arrow keys move — so it knows where marks are and not where
 * chains end. `versionGraph` falls back to the deepest mark, drawing a branch
 * that ends at its last named version.
 *
 * ⚠ **Tolerant of a summary that predates the graph.** A `.amdr` written before
 * `branchRecords` existed answers without those fields, and a chooser must show
 * what it can rather than nothing.
 */
export function graphOfSummary(s: VersionSummaryDto | null): VersionGraph | null {
  if (!s) return null;

  const records = s.branchRecords ?? [];
  const marks = (s.allMarks ?? []).map(([name, at, time, branch]) => ({
    name,
    at,
    time,
    branch,
  }));

  /**
   * ⚠ **Falls back to the CURRENT branch's marks when there are no `allMarks`.**
   * An older file still has `marks`, and a graph of the branch a drawing is
   * standing on beats no graph at all.
   */
  const fallback = marks.length
    ? marks
    : (s.marks ?? []).map(([name, at, time]) => ({ name, at, time, branch: s.branch }));

  return versionGraph({
    current: s.branch,
    branches: records.map((b) => ({ name: b.name, from: b.from, forkAt: b.forkAt })),
    marks: fallback,
  });
}
