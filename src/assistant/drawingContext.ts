import type { Drawing } from "../engine/scene/drawing";
import { MODEL_SPACE } from "../engine/scene/layout";

/**
 * Build a concise, semantic summary of the drawing (space, entity counts by
 * type, active layers, blocks, sheets, named views, and 2D extents) so a model
 * has high-level structure above raw entity lists (`plan.md` §7.3).
 */
export function summarizeDrawingContext(drawing: Drawing): string {
  const space =
    drawing.activeSpace === MODEL_SPACE
      ? "Model"
      : (drawing.layout(drawing.activeSpace)?.name ?? drawing.activeSpace);
  const all = [...drawing.all()];
  const byType = new Map<string, number>();
  const byLayer = new Map<string, number>();
  for (const e of all) {
    byType.set(e.type, (byType.get(e.type) ?? 0) + 1);
    const lname = drawing.layer(e.layerId)?.name ?? e.layerId;
    byLayer.set(lname, (byLayer.get(lname) ?? 0) + 1);
  }
  const typeSummary =
    byType.size > 0
      ? [...byType.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([k, n]) => k + ":" + String(n))
          .join(", ")
      : "none";
  const layerSummary =
    byLayer.size > 0
      ? [...byLayer.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([k, n]) => k + ":" + String(n))
          .join(", ")
      : "none";
  const ext = drawing.extents();
  const boundsLine = ext
    ? [
        "extents=",
        ext.minX.toFixed(2),
        ",",
        ext.minY.toFixed(2),
        "..",
        ext.maxX.toFixed(2),
        ",",
        ext.maxY.toFixed(2),
      ].join("")
    : "extents=empty";

  return [
    ["space=", space, "; entities=", String(all.length), "; selected=", String(drawing.selected.size)].join(""),
    ["types=", typeSummary].join(""),
    ["layers=", layerSummary].join(""),
    [
      "blocks=",
      String(drawing.blocks().length),
      "; sheets=",
      String(drawing.layouts().length),
      "; namedViews=",
      String(drawing.views.size),
    ].join(""),
    boundsLine,
  ].join("\n");
}

/** Attach semantic drawing context to a drafter's prompt without altering the raw stored thread question. */
export function buildContextualQuestion(drawing: Drawing, question: string): string {
  return ["[Drawing context]", summarizeDrawingContext(drawing), "", "[Question]", question].join("\n");
}
