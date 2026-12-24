/**
 * Annotation → geometry (spec.md §13, plan.md B8) — **Phase 3, slice 3.**
 *
 * **NEW in Build.** `annotation.ts` says what a dimension or a tag *is*; this turns it into
 * entities the renderer, the plotter and the DXF writer already understand.
 *
 * ⚠ **A dimension emits Draft's own `DimensionEntity`, not lines and text.** Draft has a
 * dimension subsystem — styles, arrowheads, extension lines, the §3.10 associativity pass, a
 * DXF writer that knows what a dimension is — and rebuilding any of it here would be B1's
 * whole argument in reverse. Build supplies the one thing Draft cannot: *which element* each
 * end came from.
 *
 * ⚠ **Everything is sized through `paperToModel`** (§13.1). One seam.
 *
 * ⚠ **Annotation is emitted UNDER THE ACTIVE VIEW ONLY** (B8). A dimension in a plan does not
 * appear in the 3D view, and that is not a filter — it is what "view-owned" means.
 */

import { DEFAULT_APPEARANCE, makeCircle, makeLine, makePolyline, makeText, type Entity } from "../../engine/scene/entity";
import { makeDimensionFields } from "../../engine/scene/dimension";
import type { ElementModel } from "../element/model";
import type { Issue } from "../element/issue";
import { graphKey } from "../element/ids";
import { paperToModel, type View } from "./view";
import {
  defaultTagShapeForCategory,
  isOverridden,
  resolveReference,
  resolveSpotText,
  tagContent,
  type Annotation,
} from "./annotation";
import { CLOUD_SCALLOP_MM, cloudVertices } from "./revision";

/** The layer annotation lands on, matching the emitter's. */
const EMIT_LAYER = "0";

/** What annotating a view produced. */
export interface AnnotateResult {
  readonly entities: Entity[];
  /** §0.6 issues — an orphaned reference is a **Warning** (§13.2). */
  readonly issues: Issue[];
}

/**
 * Emit a view's annotation (§13).
 *
 * ⚠ **A dimension whose reference is gone is REPORTED AND KEPT VISIBLE**, never silently
 * deleted and never left pointing at nothing. §13.2 is explicit that *"both alternatives lose
 * information the drafter needs"* — so the dimension keeps whichever end still resolves and
 * raises §0.6's `orphanedDimension`, a kind that has existed since Phase 1 with nothing
 * raising it until now.
 */
export function annotateView(model: ElementModel, view: View): AnnotateResult {
  const entities: Entity[] = [];
  const issues: Issue[] = [];

  for (const a of model.annotations(view.id)) {
    const key = graphKey("element", a.id);
    if (a.kind === "text") {
      entities.push({
        ...makeText(
          `${a.id}:text`,
          a.at,
          a.content,
          paperToModel(a.heightMm, view),
          EMIT_LAYER,
        ),
        generatedBy: key,
      });
      continue;
    }

    if (a.kind === "detail") {
      const pts = a.points;
      if (pts.length < 2) continue;
      const appearance = a.color ? { ...DEFAULT_APPEARANCE, color: a.color } : DEFAULT_APPEARANCE;

      if (a.detailKind === "detailLine") {
        entities.push({
          ...makePolyline(
            `${a.id}:dline`,
            pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
            false,
            EMIT_LAYER,
          ),
          ...appearance,
          generatedBy: key,
        });
        continue;
      }

      if (a.detailKind === "filledRegion") {
        const polyPts =
          pts.length === 2
            ? [
                { x: pts[0]!.x, y: pts[0]!.y },
                { x: pts[1]!.x, y: pts[0]!.y },
                { x: pts[1]!.x, y: pts[1]!.y },
                { x: pts[0]!.x, y: pts[1]!.y },
              ]
            : pts;
        entities.push({
          ...makePolyline(
            `${a.id}:freg:border`,
            polyPts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
            true,
            EMIT_LAYER,
          ),
          ...appearance,
          generatedBy: key,
        });
        if (a.pattern === "hatch" || !a.pattern) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const p of polyPts) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
          const spanW = maxX - minX;
          const spanH = maxY - minY;
          const step = Math.max(paperToModel(2.5, view), Math.min(spanW, spanH) / 14);
          let idx = 0;
          if (step > 0 && Number.isFinite(step) && idx < 80) {
            for (let d = step; d < spanW + spanH && idx < 80; d += step) {
              const x1 = minX + Math.max(0, d - spanH);
              const y1 = minY + Math.min(d, spanH);
              const x2 = minX + Math.min(d, spanW);
              const y2 = minY + Math.max(0, d - spanW);
              if (Math.hypot(x2 - x1, y2 - y1) > 1e-3) {
                entities.push({
                  ...makeLine(`${a.id}:freg:h${idx++}`, { x: x1, y: y1 }, { x: x2, y: y2 }, EMIT_LAYER),
                  ...appearance,
                  generatedBy: key,
                });
              }
            }
          }
        }
        continue;
      }

      if (a.detailKind === "insulation") {
        const p0 = pts[0]!;
        const p1 = pts[pts.length - 1]!;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy);
        if (len <= 1e-3) continue;
        const ux = dx / len;
        const uy = dy / len;
        const nx = -uy;
        const ny = ux;
        const width = Math.max(10, a.widthMm ?? 100);
        const halfW = width * 0.5;
        const pitch = Math.max(width * 0.45, len / 40);
        const steps = Math.max(4, Math.min(80, Math.round(len / pitch)));
        const verts: { x: number; y: number; bulge: number }[] = [];
        for (let i = 0; i <= steps; i++) {
          const tPos = (len * i) / steps;
          const side = i % 2 === 0 ? -1 : 1;
          verts.push({
            x: p0.x + ux * tPos + nx * halfW * side,
            y: p0.y + uy * tPos + ny * halfW * side,
            bulge: 0,
          });
        }
        entities.push({
          ...makePolyline(`${a.id}:insul`, verts, false, EMIT_LAYER),
          ...appearance,
          generatedBy: key,
        });
        continue;
      }

      if (a.detailKind === "breakLine") {
        const p0 = pts[0]!;
        const p1 = pts[pts.length - 1]!;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy);
        if (len <= 1e-3) continue;
        const ux = dx / len;
        const uy = dy / len;
        const nx = -uy;
        const ny = ux;
        const midX = (p0.x + p1.x) * 0.5;
        const midY = (p0.y + p1.y) * 0.5;
        const jogHalf = Math.min(len * 0.14, Math.max(paperToModel(2.2, view), len * 0.08));
        const amp = jogHalf * 1.4;
        entities.push({
          ...makePolyline(
            `${a.id}:break`,
            [
              { x: p0.x, y: p0.y, bulge: 0 },
              { x: midX - ux * jogHalf, y: midY - uy * jogHalf, bulge: 0 },
              { x: midX - ux * (jogHalf * 0.35) + nx * amp, y: midY - uy * (jogHalf * 0.35) + ny * amp, bulge: 0 },
              { x: midX + ux * (jogHalf * 0.35) - nx * amp, y: midY + uy * (jogHalf * 0.35) - ny * amp, bulge: 0 },
              { x: midX + ux * jogHalf, y: midY + uy * jogHalf, bulge: 0 },
              { x: p1.x, y: p1.y, bulge: 0 },
            ],
            false,
            EMIT_LAYER,
          ),
          ...appearance,
          generatedBy: key,
        });
        continue;
      }

      if (a.detailKind === "calloutNote") {
        const anchor = pts[0]!;
        const tip = pts[pts.length - 1]!;
        const textH = paperToModel(2.4, view);
        const text = a.label?.trim() || "NOTE";
        const padX = textH * 0.6;
        const padY = textH * 0.45;
        const boxW = Math.max(textH * 4, text.length * textH * 0.62) + padX * 2;
        const boxH = textH + padY * 2;
        const left = tip.x;
        const bottom = tip.y - boxH * 0.5;
        entities.push({
          ...makeLine(`${a.id}:cn:ldr`, anchor, { x: left, y: tip.y }, EMIT_LAYER),
          ...appearance,
          generatedBy: key,
        });
        entities.push({
          ...makePolyline(
            `${a.id}:cn:box`,
            [
              { x: left, y: bottom, bulge: 0 },
              { x: left + boxW, y: bottom, bulge: 0 },
              { x: left + boxW, y: bottom + boxH, bulge: 0 },
              { x: left, y: bottom + boxH, bulge: 0 },
            ],
            true,
            EMIT_LAYER,
          ),
          ...appearance,
          generatedBy: key,
        });
        entities.push({
          ...makeText(
            `${a.id}:cn:txt`,
            { x: left + padX, y: tip.y },
            text,
            textH,
            EMIT_LAYER,
            { hAlign: "left", vAlign: "middle" },
          ),
          ...appearance,
          generatedBy: key,
        });
        continue;
      }
      continue;
    }

    if (a.kind === "spot") {
      const r = paperToModel(1.5, view);
      const off = a.offsetMm ?? { x: 6, y: 6 };
      const labelPos = {
        x: a.at.x + paperToModel(off.x, view),
        y: a.at.y + paperToModel(off.y, view),
      };
      const textH = paperToModel(2.2, view);
      entities.push({
        ...makeCircle(`${a.id}:spot:ring`, a.at, r, EMIT_LAYER),
        generatedBy: key,
      } as Entity);
      entities.push({
        ...makeLine(`${a.id}:spot:h`, { x: a.at.x - r * 1.4, y: a.at.y }, { x: a.at.x + r * 1.4, y: a.at.y }, EMIT_LAYER),
        generatedBy: key,
      });
      entities.push({
        ...makeLine(`${a.id}:spot:v`, { x: a.at.x, y: a.at.y - r * 1.4 }, { x: a.at.x, y: a.at.y + r * 1.4 }, EMIT_LAYER),
        generatedBy: key,
      });
      entities.push({
        ...makeLine(`${a.id}:spot:ldr`, a.at, labelPos, EMIT_LAYER),
        generatedBy: key,
      });
      entities.push({
        ...makeText(`${a.id}:spot:txt`, labelPos, resolveSpotText(model, a, view), textH, EMIT_LAYER),
        generatedBy: key,
      });
      continue;
    }

    if (a.kind === "tag") {
      const element = model.element(a.elementId);
      const at = resolveReference(model, { elementId: a.elementId, at: "centre" });
      const content = tagContent(model, a);
      if (!at || !element || content === null) {
        issues.push(orphan(a, `Tag ${a.id} points at an element that is gone`));
        continue;
      }
      if (content === "") {
        issues.push(orphan(a, `Tag ${a.id} reads "${a.parameter}", which this element has no value for`));
      }
      const textH = paperToModel(2.5, view);
      const textPos = {
        x: at.x + paperToModel(a.offsetMm.x, view),
        y: at.y + paperToModel(a.offsetMm.y, view),
      };
      const shape =
        a.parameter === "keynote"
          ? "plain"
          : a.shape === "auto"
            ? defaultTagShapeForCategory(element.category)
            : (a.shape ?? "plain");

      entities.push({
        ...makeText(
          `${a.id}:tag`,
          textPos,
          content,
          textH,
          EMIT_LAYER,
          shape !== "plain" ? { hAlign: "center", vAlign: "middle" } : undefined,
        ),
        generatedBy: key,
      });

      if (shape !== "plain" && content.trim().length > 0) {
        const padX = textH * 0.65;
        const padY = textH * 0.45;
        const halfW = Math.max(textH * 1.4, (content.length * textH * 0.6) / 2) + padX;
        const halfH = textH / 2 + padY;
        const cx = textPos.x;
        const cy = textPos.y;
        let verts: { x: number; y: number; bulge: number }[];
        if (shape === "pill") {
          const r = halfH;
          const flat = Math.max(textH * 0.4, halfW - r);
          verts = [
            { x: cx - flat, y: cy + r, bulge: 1 },
            { x: cx - flat, y: cy - r, bulge: 0 },
            { x: cx + flat, y: cy - r, bulge: 1 },
            { x: cx + flat, y: cy + r, bulge: 0 },
          ];
        } else if (shape === "hexagon") {
          const tip = halfH * 0.7;
          const hw = Math.max(halfW, halfH * 1.1);
          verts = [
            { x: cx - hw + tip, y: cy + halfH, bulge: 0 },
            { x: cx + hw - tip, y: cy + halfH, bulge: 0 },
            { x: cx + hw, y: cy, bulge: 0 },
            { x: cx + hw - tip, y: cy - halfH, bulge: 0 },
            { x: cx - hw + tip, y: cy - halfH, bulge: 0 },
            { x: cx - hw, y: cy, bulge: 0 },
          ];
        } else if (shape === "circle") {
          const r = Math.max(halfW, halfH);
          verts = [
            { x: cx - r, y: cy, bulge: 1 },
            { x: cx + r, y: cy, bulge: 1 },
          ];
        } else if (shape === "diamond") {
          const rx = halfW * 1.18;
          const ry = halfH * 1.35;
          verts = [
            { x: cx, y: cy + ry, bulge: 0 },
            { x: cx + rx, y: cy, bulge: 0 },
            { x: cx, y: cy - ry, bulge: 0 },
            { x: cx - rx, y: cy, bulge: 0 },
          ];
        } else {
          verts = [
            { x: cx - halfW, y: cy - halfH, bulge: 0 },
            { x: cx + halfW, y: cy - halfH, bulge: 0 },
            { x: cx + halfW, y: cy + halfH, bulge: 0 },
            { x: cx - halfW, y: cy + halfH, bulge: 0 },
          ];
        }
        entities.push({
          ...makePolyline(`${a.id}:frame`, verts, true, EMIT_LAYER),
          generatedBy: key,
        });

        const dist = Math.hypot(cx - at.x, cy - at.y);
        if (dist > textH * 1.4) {
          const vx = at.x - cx;
          const vy = at.y - cy;
          const vlen = Math.hypot(vx, vy) || 1;
          const border = {
            x: cx + (vx / vlen) * Math.min(halfW, vlen * 0.45),
            y: cy + (vy / vlen) * Math.min(halfH, vlen * 0.45),
          };
          entities.push({
            ...makeLine(`${a.id}:ldr`, at, border, EMIT_LAYER),
            generatedBy: key,
          });
        }
      }

      if (a.parameter === "keynote" && content.trim().length > 0) {
        const padX = textH * 0.55;
        const padY = textH * 0.45;
        const boxW = Math.max(textH * 4, content.length * textH * 0.62) + padX * 2;
        const boxH = textH + padY * 2;
        const left = textPos.x - padX;
        const bottom = textPos.y - padY;
        const right = left + boxW;
        const top = bottom + boxH;
        const box = makePolyline(
          `${a.id}:box`,
          [
            { x: left, y: bottom, bulge: 0 },
            { x: right, y: bottom, bulge: 0 },
            { x: right, y: top, bulge: 0 },
            { x: left, y: top, bulge: 0 },
          ],
          true,
          EMIT_LAYER,
        );
        entities.push({ ...box, generatedBy: key });

        const dist = Math.hypot(textPos.x - at.x, textPos.y - at.y);
        if (dist > textH * 0.8) {
          const midY = bottom + boxH * 0.5;
          const attachRight = at.x >= textPos.x + boxW * 0.5;
          const boxEdge = { x: attachRight ? right : left, y: midY };
          const shoulderLen = textH * 1.4;
          const shoulder = {
            x: attachRight ? right + shoulderLen : left - shoulderLen,
            y: midY,
          };
          entities.push({
            ...makeLine(`${a.id}:ldr0`, at, shoulder, EMIT_LAYER),
            generatedBy: key,
          });
          entities.push({
            ...makeLine(`${a.id}:ldr1`, shoulder, boxEdge, EMIT_LAYER),
            generatedBy: key,
          });
          const vx = shoulder.x - at.x;
          const vy = shoulder.y - at.y;
          const vlen = Math.hypot(vx, vy) || 1;
          const ux = vx / vlen;
          const uy = vy / vlen;
          const px = -uy;
          const py = ux;
          const headLen = textH * 1.05;
          const headHalf = textH * 0.36;
          entities.push({
            ...makeLine(
              `${a.id}:arr0`,
              at,
              { x: at.x + ux * headLen + px * headHalf, y: at.y + uy * headLen + py * headHalf },
              EMIT_LAYER,
            ),
            generatedBy: key,
          });
          entities.push({
            ...makeLine(
              `${a.id}:arr1`,
              at,
              { x: at.x + ux * headLen - px * headHalf, y: at.y + uy * headLen - py * headHalf },
              EMIT_LAYER,
            ),
            generatedBy: key,
          });
        }
      }
      continue;
    }

    const from = resolveReference(model, a.from);
    const to = resolveReference(model, a.to);
    if (!from || !to) {
      const missingRef = !from ? a.from : a.to;
      const missingId = "elementId" in missingRef ? missingRef.elementId : `grid:${missingRef.gridId}`;
      issues.push(
        orphan(
          a,
          `Dimension ${a.id} measures ${missingId}, which is gone — ` +
            `it is kept and marked rather than deleted`,
        ),
      );
      continue;
    }

    // The dimension line, offset perpendicular to the measured baseline in PAPER units.
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const off = paperToModel(a.offsetMm, view);
    const n = { x: -dy / len, y: dx / len };
    const linePoint = {
      x: (from.x + to.x) / 2 + n.x * off,
      y: (from.y + to.y) / 2 + n.y * off,
    };

    const effectiveOverride = a.equalize && !isOverridden(a) ? "EQ" : a.textOverride;
    entities.push({
      id: `${a.id}:dim`,
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", from, to, linePoint, {
        // ⚠ The MEASUREMENT is computed from the resolved points, never stored on the
        // annotation. That is what makes §13.2's "a dimension to a wall face follows the
        // wall" true: move the wall and this number is different next regeneration.
        measurement: len,
        ...(effectiveOverride !== undefined ? { textOverride: effectiveOverride } : {}),
      }),
      generatedBy: key,
    } as Entity);

    if (isOverridden(a) && !a.equalize) {
      // ⚠ §13.2 calls an overridden dimension "the single most dangerous object in a drawing
      // set", and requires it be visibly marked. Reported so §0.6's surfaces show it; the
      // in-view marker is what makes it visible.
      issues.push({
        kind: "orphanedDimension",
        subject: a.id,
        message:
          `Dimension ${a.id} shows "${a.textOverride}" rather than what it measures ` +
          `(${Math.round(len)}). requires an overridden dimension be visibly marked.`,
        at: linePoint,
      });
    }
  }

  // §12.4's revision clouds — view-owned exactly as annotation is (B8), and emitted here so
  // there is ONE place that turns a view's marks into entities.
  for (const cloud of model.clouds(view.id)) {
    entities.push({
      ...makePolyline(
        `${cloud.id}:cloud`,
        cloudVertices(cloud.from, cloud.to, paperToModel(CLOUD_SCALLOP_MM, view)),
        true,
        EMIT_LAYER,
      ),
      generatedBy: graphKey("element", cloud.id),
    } as Entity);
  }

  return { entities, issues };
}

function orphan(a: Annotation, message: string): Issue {
  return { kind: "orphanedDimension", subject: a.id, message };
}
