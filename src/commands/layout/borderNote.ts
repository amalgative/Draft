import { t } from "../../i18n/t";
import { hardwareMargin } from "../../engine/scene/plotPresets";
import type { FitBorder } from "../../engine/scene/printerBorder";
import { unitName, type BaseUnit } from "../../engine/units/units";

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * The sentence that says WHOSE border a fit keeps, or null when there is
 * nothing to say (a PDF, which keeps the stand-in it always has).
 *
 * ⚠⚠ `unknown` is never null: a printer that could not answer falls back to
 * the quarter inch, and the ruling is that the dialog SAYS so.
 */
export function borderNote(border: FitBorder | undefined, base: BaseUnit): string | null {
  if (!border || border.source === "default") return null;
  const unit = unitName(base);
  const printer = border.printer ?? "";
  return border.source === "unknown"
    ? t("plot.border.unknown", { printer, border: round(border.x), unit })
    : t("plot.border.printer", { printer, x: round(border.x), y: round(border.y), unit });
}

/** What the PDF button does instead, when its plot differs from the printer's. */
export function pdfKeepsNote(base: BaseUnit, scale: string): string {
  return t("plot.border.pdfKeeps", { border: round(hardwareMargin(base)), unit: unitName(base), scale });
}
