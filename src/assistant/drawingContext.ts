import type { Drawing } from "../engine/scene/drawing";
import { MODEL_SPACE } from "../engine/scene/layout";
import { printGraph } from "../engine/graph/graphText";
import { evaluateGraph } from "../engine/graph/evaluate";
import { documentKindOf, unitsOf } from "../state/documents";
import { getBimCanvasHooks } from "../state/bimCanvasHooks";
import { printShaderGraph } from "../engine/render3d/shaderGraph";
import { materialColorHex } from "../engine/scene/materialEdit";

export interface DrawingContextOptions {
  readonly projectBrief?: string;
  readonly recentHistory?: string;
}

/**
 * Build a concise semantic summary of the drawing (space, entity counts by
 * type, layers, blocks, sheets, views, extents, units, doc kind, active
 * selection, Node Graph `.graph.txt` + locked nodes + eval status, `.amsys`
 * parameters, optional project brief, and recent conversation history).
 */
export function summarizeDrawingContext(
  drawing: Drawing,
  opts?: DrawingContextOptions,
): string {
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

  const activeLayerName = drawing.layer(drawing.activeLayer)?.name ?? drawing.activeLayer;
  const docKind = documentKindOf(drawing);
  const unitSpec = unitsOf(drawing);

  const lines: string[] = [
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
    ["units=", unitSpec.baseUnit, "; activeLayer=", activeLayerName, "; docKind=", docKind].join(""),
  ];

  if (drawing.selected.size > 0) {
    const selItems = [...drawing.selected]
      .slice(0, 12)
      .map((id) => {
        const ent = drawing.get(id);
        return ent ? `${id}:${ent.type}` : id;
      });
    const more = drawing.selected.size > 12 ? ` (+${drawing.selected.size - 12} more)` : "";
    lines.push(`selection=${selItems.join(", ")}${more}`);
  }

  const graph = drawing.nodeGraph();
  if (graph.nodes.length > 0) {
    const lockedIds = graph.nodes.filter((n) => n.locked).map((n) => n.id);
    lines.push("", "[Node graph]");
    if (lockedIds.length > 0) {
      lines.push(`lockedNodes=${lockedIds.join(", ")}`);
    }
    lines.push(printGraph(graph));
    const evalResult = evaluateGraph(graph, {
      nextId: () => "ctx_0",
      layerId: drawing.activeLayer,
      lookup: (id) => drawing.get(id),
      definition: (id) => drawing.block(id),
    });
    if (evalResult.refusal) {
      lines.push(`graphError=${evalResult.refusal.key}`);
    }
    if (evalResult.undrawn > 0) {
      lines.push(`graphUndrawn=${String(evalResult.undrawn)}`);
    }
  }

  const compGraphs = drawing.blocks().filter((b) => b.graph && b.graph.nodes.length > 0);
  if (compGraphs.length > 0) {
    lines.push("", "[Component graphs]");
    for (const b of compGraphs.slice(0, 12)) {
      const g = b.graph!;
      const lockedIds = g.nodes.filter((n) => n.locked).map((n) => n.id);
      const lockPart = lockedIds.length > 0 ? " locked=" + lockedIds.join(",") : "";
      lines.push([b.name, ": ", String(g.nodes.length), " nodes", lockPart].join(""));
    }
  }

  const materials = drawing.materials();
  if (materials.length > 0) {
    lines.push("", "[Materials]");
    let printedGraphs = 0;
    for (const m of materials.slice(0, 16)) {
      const col = materialColorHex(m.pbr?.baseColor ?? m.diffuse);
      const rough = (m.pbr?.roughness ?? (m.shine > 0 ? 1 - m.shine / 255 : 0.5)).toFixed(2);
      const metal = (m.pbr?.metallic ?? m.reflectivity).toFixed(2);
      const sgPart = m.shaderGraph ? " shaderNodes=" + String(m.shaderGraph.nodes.length) : "";
      lines.push([m.name, ": color=", col, " rough=", rough, " metal=", metal, sgPart].join(""));
      if (m.shaderGraph && printedGraphs < 3) {
        lines.push(printShaderGraph(m.shaderGraph));
        printedGraphs++;
      }
    }
  }

  const bimSummary = getBimCanvasHooks()?.getBimSummary?.(drawing);
  if (bimSummary) {
    lines.push("", "[BIM]");
    if (bimSummary.levels.length > 0) {
      lines.push(
        `levels=${bimSummary.levels.map((l) => `${l.name}@${Math.round(l.elevationMm)}mm`).join(", ")}`,
      );
    }
    const countEntries = Object.entries(bimSummary.counts).sort((a, b) => a[0].localeCompare(b[0]));
    if (countEntries.length > 0) {
      lines.push(`elements=${countEntries.map(([k, n]) => `${k}:${n}`).join(", ")}`);
    }
    lines.push(`bimSheets=${bimSummary.sheetCount}; specItems=${bimSummary.specItemCount}`);
  }

  if (drawing.system) {
    const params = drawing.system.parameters
      .map((p) => `${p.name}=${String(p.default)}`)
      .slice(0, 20);
    lines.push("", "[System]");
    if (drawing.system.meta.name) lines.push(`name=${drawing.system.meta.name}`);
    if (params.length > 0) lines.push(`params=${params.join(", ")}`);
  }

  if (opts?.projectBrief?.trim()) {
    lines.push("", "[Project brief]", opts.projectBrief.trim());
  }

  if (opts?.recentHistory?.trim()) {
    lines.push("", "[Recent conversation]", opts.recentHistory.trim());
  }

  return lines.join("\n");
}

/** Attach semantic drawing context to a drafter's prompt without altering the raw stored thread question. */
export function buildContextualQuestion(
  drawing: Drawing,
  question: string,
  opts?: DrawingContextOptions,
): string {
  return ["[Drawing context]", summarizeDrawingContext(drawing, opts), "", "[Question]", question].join("\n");
}
