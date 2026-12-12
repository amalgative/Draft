import type { FileFormat } from "./fileDialogRequest";

/**
 * Which format ROW a save was accepted under — for callers offering two rows
 * that write the same extension.
 *
 * ⚠⚠ **Why this exists.** Save As and EXPORT dispatch on the extension of the
 * path the chooser hands back, which is right while every row's extension is
 * different. EXPORT's laser-profile row writes `.dxf`, exactly as the DXF row
 * does, so the path alone cannot say which of the two the drafter picked — and
 * guessing the ordinary DXF would hand a laser the whole drawing, text and all.
 *
 * ⚠ **A side table rather than a second return value**, because the request's
 * answer is `string[]` in `fileDialogRequest.ts`, which is byte-identity gated
 * against Redline's copy. Keyed by the caller's own `formats` ARRAY, so only the
 * caller that built it can read the answer, and a request that never noted one
 * (headless, or the All-files row) reads `undefined` — dispatch by extension,
 * as before.
 */
const chosen = new WeakMap<readonly FileFormat[], FileFormat>();

/** The chooser records the row a save was accepted under. */
export function noteFormatChosen(offered: readonly FileFormat[], format: FileFormat): void {
  chosen.set(offered, format);
}

/** The row accepted from `offered`, or undefined when none was recorded. */
export function formatChosenFrom(offered: readonly FileFormat[]): FileFormat | undefined {
  return chosen.get(offered);
}
