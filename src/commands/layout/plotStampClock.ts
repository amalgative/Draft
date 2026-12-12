/**
 * The clock reading a PLOT STAMP prints — ONE producer for the plot dialog and
 * PUBLISH (2026-10-06).
 *
 * ⚠ `sv-SE` is `YYYY-MM-DD HH:MM` — sortable, unambiguous between the
 * conventions that read 08-09 two different ways, and the format this repo's
 * own records use. It is deliberately NOT the app language: a stamp is a
 * record on paper, and a date that changes shape with the drafter's language
 * is a date two readers can read differently.
 *
 * ⚠ Extracted because PUBLISH needed the same reading: two copies of this
 * expression would be two producers of one string on the same sheet of paper,
 * free to drift the first time either is touched.
 */
export function plotStampClock(at: Date): string {
  return at.toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
}
