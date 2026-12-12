/**
 * **Will this panel fit a narrow dock?** — asked of the DOM, since jsdom lays
 * nothing out (moved here from `sheetPanelOverflow.test.tsx` when the Materials
 * list needed the same question, DRIVE 10-19).
 *
 * A panel scrolls sideways when something in it cannot be narrower than its
 * contents. Measured in WebKitGTK at 260 px, three ways it happened: a grid track
 * whose minimum is its contents' (`1fr` is `minmax(auto, 1fr)`), a table column
 * holding a `Select` (whose minimum is its whole label), and a table column
 * holding one unbroken name. These read the inline styles that decide each, so a
 * test can pin the property whose ABSENCE was measured to overflow.
 *
 * ⚠ What they cannot see: a column of FIXED-width things (toggles, a colour
 * well) that is too wide by itself, and anything styled from a stylesheet.
 */

/** A track list split at its top-level spaces: `90px minmax(0, 1fr)` → `90px`, `minmax(0, 1fr)`. */
export function tracks(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of list.trim()) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === " " && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const ZERO_MIN = /^minmax\(\s*0(px)?\s*,/;

/** A track whose minimum cannot be its contents': a fixed length, or `minmax(0, …)`. */
export const boundedTrack = (track: string): boolean => /^\d+(\.\d+)?px$/.test(track) || ZERO_MIN.test(track);

/**
 * A cell whose contents may be narrower than their own minimum width: text that
 * may break ANYWHERE (`break-word` does not lower min-content; `anywhere` does),
 * or one child that is a single `minmax(0, 1fr)` grid, whose min-content is zero.
 */
export function givesWay(cell: HTMLTableCellElement): boolean {
  if (cell.style.overflowWrap === "anywhere") return true;
  const only = cell.children.length === 1 ? (cell.children[0] as HTMLElement) : null;
  return (
    !!only &&
    only.style.display === "grid" &&
    tracks(only.style.gridTemplateColumns).length === 1 &&
    ZERO_MIN.test(only.style.gridTemplateColumns)
  );
}

/**
 * Each table under `root` that has NO column giving way in every body row,
 * described by its header text. Rows that span the table (`colSpan > 1`, a
 * "new name" row) are not columns and are skipped.
 */
export function rigidTables(root: ParentNode): string[] {
  return [...root.querySelectorAll("table")].flatMap((table, i) => {
    const rows = [...(table.tBodies[0]?.rows ?? [])].filter((r) => [...r.cells].every((c) => c.colSpan === 1));
    if (rows.length === 0) return [`table ${i} (${table.tHead?.textContent}) has no body rows to judge`];
    const columns = rows[0]!.cells.length;
    const yielding = [...Array(columns).keys()].filter((c) => rows.every((r) => givesWay(r.cells[c]!)));
    return yielding.length > 0 ? [] : [`table ${i} (${table.tHead?.textContent})`];
  });
}
