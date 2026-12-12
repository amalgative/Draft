import { documentLabel } from "../../state/documents";
import type { Drawing } from "../../engine/scene/drawing";

/**
 * The plot stamp's two IDENTITY fields — what the drawing is called and who
 * plotted it — ONE answer for the preview (`PlotPreview`) and the plotted set
 * (`planSet`), which each wrote their own and disagreed.
 *
 * ⛔ **`drawingName` is the name the drafter SEES, `documentLabel`** (ruled
 * 2026-10-21). Both read `drawing.name` — the `DrawingN` a document was made
 * as, which no SAVE AS changes — so a sheet saved as `inch.amdr` was stamped
 * "Drawing2" on paper, the defect CLOSE's echo had (DRIVE nd1).
 *
 * ⛔ **`login` is EMPTY — Draft has no login.** The preview had already ruled
 * this, after driving showed `Login name — sfb4shj3`: §18.2's AUTHOR TAG is an
 * id SCOPE (two to eight lower-case alphanumerics, minted so §18's merge can
 * tell whose handles are whose) and nobody's name. `planSet` still passed the
 * tag, so the PDF stamped what the preview had been fixed not to show. The
 * field stays in the portable model for a host that has a login.
 */
export function plotStampIdentity(drawing: Drawing): { readonly drawingName: string; readonly login: string } {
  return { drawingName: documentLabel(drawing), login: "" };
}
