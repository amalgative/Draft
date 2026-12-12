import { worldToScreen, type CameraState, type Point } from "../engine/viewport/camera";
import { applyToPoint, IDENTITY, type Mat } from "../engine/geometry/mat";
import {
  ellipseSweep,
  ellipseTilt,
  flattenEllipse,
  majorRadius,
  minorRadius,
  transformEllipse,
  type Ellipse,
} from "../engine/geometry/ellipse";
import { tessellateArc } from "../engine/geometry/arc";
import { TAU } from "../engine/geometry/vec";
import { flatten, type Entity } from "../engine/scene/entity";
import { silhouetteOf, worldPathsOf, type Point3 } from "../engine/render3d/wireframe";
import type { Drawing } from "../engine/scene/drawing";
import {
  GHOST_TOLERANCE,
  previewContext,
  previewPaths,
} from "../engine/render/previewGeometry";

/**
 * Preview ("ghost") geometry for the in-progress command — the rubber band, the
 * dynamic circle, the selection rectangle.
 *
 * A command describes its preview in its OWN coordinates and never touches a
 * canvas; the interaction layer paints it. That keeps commands headless and
 * unit-testable (plan.md §3.2): a test can assert what the ghost contains
 * without a DOM.
 *
 * "Its own coordinates" means the CONSTRUCTION PLANE's frame (§16.1) — the same
 * frame every point a command receives is in, and the same one the geometry it
 * is about to commit will be stored in. `paint` takes the projection to plan, so
 * a rubber band drawn on a tilted plane appears foreshortened exactly as the
 * line it is previewing will. On the world plane the projection is the identity
 * and this is the plain world-coordinate buffer it has always been.
 *
 * The buffer is rebuilt every cursor move, so shapes are transient by design.
 */
export type GhostShape =
  | { kind: "line"; a: Point; b: Point }
  | { kind: "polyline"; points: Point[]; closed?: boolean }
  | { kind: "circle"; center: Point; radius: number }
  | { kind: "arc"; center: Point; radius: number; startAngle: number; endAngle: number }
  | { kind: "ellipse"; ellipse: Ellipse }
  /**
   * The one shape in PLAN rather than on the construction plane, and the
   * exception is not an oversight: a marquee is a SCREEN gesture the pane emits,
   * not geometry a command is placing (§3.1). Its other two producers — MVIEW's
   * viewport rectangle and TEXT's wrap-width box — are paper space and
   * annotation, and annotation is refused on a tilted plane (§16.3), so no
   * producer of a `rect` is ever on one.
   */
  | { kind: "rect"; a: Point; b: Point; style: "window" | "crossing" }
  | { kind: "marker"; at: Point }
  /**
   * A whole ENTITY the command is about to commit — a solid, most of all — in
   * the WORLD rather than on the construction plane.
   *
   * ⚠⚠ **The one shape that is not in the construction plane's frame, and it
   * cannot be.** Every shape above is a 2D path a command places on the plane; a
   * solid's preview is three-dimensional, and flattening it onto the plane is the
   * preview that shows EXTRUDE's height as nothing at all. So the pane asks each
   * shape what it is: the 2D pane draws its plan (`flatten`, the path the
   * committed entity will draw there), the 3D pane its world edges
   * (`worldPathsOf`, the edges it will draw once committed).
   *
   * ⚠ **Build it with the function that builds the committed entity** —
   * `extrusionFrom`, `solidEntity` — and never a lookalike. That is what makes
   * "the result equals the last preview" a property of the code rather than of
   * two drawings happening to agree.
   */
  | { kind: "body"; entity: Entity }
  /**
   * A polyline in the WORLD — a face's NORMAL as it is pushed (spec.md §16.13),
   * the direction a measurement runs along. The 3D pane strokes it as it is;
   * the 2D pane strokes its plan, which for a vertical normal is a point and
   * draws nothing, correctly.
   */
  | { kind: "path3"; points: Point3[] };

/**
 * A previewed body's world edges, cached per ENTITY OBJECT and tolerance.
 *
 * ⚠ The pane repaints its chrome on every cursor move, and a sweep, a loft or a
 * fillet re-tessellated sixty times a second for an unchanged body is exactly the
 * load `coalescedPreview` exists to keep off the pointer. A preview entity is
 * immutable once made — a new height or radius makes a new object — so object
 * identity is the right key, and a WeakMap lets it go with the preview.
 */
const bodyPathCache = new WeakMap<Entity, { key: string; paths: Point3[][] }>();
function bodyPaths(e: Entity, tolerance: number, toward?: Point3): Point3[][] {
  const key = (toward ? [tolerance, toward.x, toward.y, toward.z] : [tolerance]).join("|");
  const hit = bodyPathCache.get(e);
  if (hit && hit.key === key) return hit.paths;
  /**
   * The body's edges, plus — with a view direction — its SILHOUETTE
   * (`silhouetteOf`), the SAME outline the scene's Wireframe draws once it is
   * committed. A rounded body has no crease edges at all, and without this a
   * fillet preview drew nothing in the 3D pane.
   */
  const paths = toward ? [...worldPathsOf(e, tolerance), ...silhouetteOf(e, tolerance, toward)] : worldPathsOf(e, tolerance);
  bodyPathCache.set(e, { key, paths });
  return paths;
}

export class GhostBuffer {
  private shapes: GhostShape[] = [];

  get isEmpty(): boolean {
    return this.shapes.length === 0;
  }

  clear(): void {
    this.shapes.length = 0;
  }

  line(a: Point, b: Point): void {
    this.shapes.push({ kind: "line", a, b });
  }

  polyline(points: Point[], closed = false): void {
    this.shapes.push({ kind: "polyline", points, closed });
  }

  circle(center: Point, radius: number): void {
    this.shapes.push({ kind: "circle", center, radius });
  }

  /** A partial circle, CCW from `startAngle` — an angular dimension's preview. */
  arc(a: { center: Point; radius: number; startAngle: number; endAngle: number }): void {
    this.shapes.push({ kind: "arc", ...a });
  }

  /** A full ellipse or an elliptical arc — ELLIPSE's preview (spec.md §5.6). */
  ellipse(e: Ellipse): void {
    this.shapes.push({ kind: "ellipse", ellipse: e });
  }

  rect(a: Point, b: Point, style: "window" | "crossing"): void {
    this.shapes.push({ kind: "rect", a, b, style });
  }

  marker(at: Point): void {
    this.shapes.push({ kind: "marker", at });
  }

  /** Preview an entity as it will be committed — see the `body` shape. */
  body(entity: Entity): void {
    this.shapes.push({ kind: "body", entity });
  }

  /** A world-space line — see the `path3` shape. */
  line3(a: Point3, b: Point3): void {
    this.shapes.push({ kind: "path3", points: [a, b] });
  }

  /** The `body` previews' entities, in the order they were added. */
  get bodyEntities(): Entity[] {
    return this.shapes.flatMap((s) => (s.kind === "body" ? [s.entity] : []));
  }

  /**
   * The `body` previews as WORLD polylines — what the 3D pane strokes.
   *
   * Separate from `paths` because those are construction-plane points the pane
   * places on the plane, and these are already in the world.
   */
  bodies(
    tolerance: number,
    /** Toward the viewer, when there is one — a crease-less body's silhouette. */
    toward?: Point3,
  ): Point3[][] {
    return this.shapes.flatMap((s) =>
      s.kind === "body" ? bodyPaths(s.entity, tolerance, toward) : s.kind === "path3" ? [s.points] : [],
    );
  }

  /**
   * The preview as POLYLINES, in the construction plane's own frame (spec.md
   * §16.6, §16.1).
   *
   * What the 3D pane needs, and the reason it is an accessor rather than a second
   * `paint`: that pane has no 2D camera to paint through — it has a projector and a
   * plane — so what has to cross the boundary is geometry, not drawing calls. The
   * canvas path above stays exactly as it was, curves and all, because a 2D pane
   * drawing a circle through `ctx.arc` is both faster and rounder than any
   * tessellation.
   *
   * ⚠ **§3.1's MARQUEE is skipped**, and that is this shape's own note read back:
   * a `rect` is a SCREEN gesture the pane emits, in plan, not geometry a command is
   * placing. The 3D pane draws its own marquee as chrome and would otherwise draw
   * a second one, in the wrong space, whenever the 2D pane started a window.
   *
   * A MARKER comes back as a degenerate one-point path. The caller draws its own
   * glyph — it is a screen-sized square in both panes, and a square in world units
   * would be a different size in each.
   */
  paths(tolerance: number): { lines: Point[][]; markers: Point[] } {
    const lines: Point[][] = [];
    const markers: Point[] = [];
    for (const s of this.shapes) {
      switch (s.kind) {
        case "line":
          lines.push([s.a, s.b]);
          break;
        case "polyline":
          lines.push(s.closed && s.points.length > 2 ? [...s.points, s.points[0]] : [...s.points]);
          break;
        case "circle":
          lines.push(
            tessellateArc(
              { center: s.center, radius: Math.abs(s.radius), startAngle: 0, endAngle: TAU },
              tolerance,
            ),
          );
          break;
        case "arc":
          lines.push(
            tessellateArc(
              {
                center: s.center,
                radius: Math.abs(s.radius),
                startAngle: s.startAngle,
                endAngle: s.endAngle,
              },
              tolerance,
            ),
          );
          break;
        case "ellipse":
          lines.push(flattenEllipse(s.ellipse, tolerance));
          break;
        case "marker":
          markers.push(s.at);
          break;
        case "rect":
        case "body":
        case "path3":
          // In the WORLD, not on the plane: `bodies` answers these.
          break;
      }
    }
    return { lines, markers };
  }

  /**
   * Paint onto a canvas already in CSS-px space.
   *
   * `plan` is the construction plane's projection into the pane (§16.1). Absent
   * — and IDENTITY — mean the same thing and are the whole of what a 2D drawing
   * ever sees.
   */
  paint(
    ctx: CanvasRenderingContext2D,
    cam: CameraState,
    colors: GhostColors,
    plan: Mat = IDENTITY,
  ): void {
    ctx.save();
    ctx.lineWidth = 1;
    for (const raw of this.shapes) {
      const s = project(raw, plan);
      switch (s.kind) {
        case "line": {
          const a = worldToScreen(cam, s.a.x, s.a.y);
          const b = worldToScreen(cam, s.b.x, s.b.y);
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          break;
        }
        case "polyline": {
          if (s.points.length < 2) break;
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          ctx.beginPath();
          s.points.forEach((p, i) => {
            const q = worldToScreen(cam, p.x, p.y);
            if (i === 0) ctx.moveTo(q.x, q.y);
            else ctx.lineTo(q.x, q.y);
          });
          if (s.closed) ctx.closePath();
          ctx.stroke();
          break;
        }
        case "circle": {
          const c = worldToScreen(cam, s.center.x, s.center.y);
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(c.x, c.y, Math.abs(s.radius) * cam.scale, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case "arc": {
          const c = worldToScreen(cam, s.center.x, s.center.y);
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          ctx.beginPath();
          // Angles negated and the sweep drawn clockwise: screen Y is flipped, so
          // a CCW world arc traces CW on the canvas.
          ctx.arc(
            c.x,
            c.y,
            Math.abs(s.radius) * cam.scale,
            -s.startAngle,
            -s.endAngle,
            true,
          );
          ctx.stroke();
          break;
        }
        case "ellipse": {
          // The same screen-Y flip the arc case above explains: the tilt and the
          // parameters both negate. Canvas's angles ARE eccentric parameters, so
          // the entity's own numbers go straight through.
          const el = s.ellipse;
          const c = worldToScreen(cam, el.center.x, el.center.y);
          const start = el.startParam ?? 0;
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.ellipse(
            c.x,
            c.y,
            majorRadius(el) * cam.scale,
            minorRadius(el) * cam.scale,
            -ellipseTilt(el),
            -start,
            -(start + ellipseSweep(el)),
            true,
          );
          ctx.stroke();
          break;
        }
        case "rect": {
          const a = worldToScreen(cam, s.a.x, s.a.y);
          const b = worldToScreen(cam, s.b.x, s.b.y);
          const x = Math.min(a.x, b.x);
          const y = Math.min(a.y, b.y);
          const w = Math.abs(b.x - a.x);
          const h = Math.abs(b.y - a.y);
          // Window = solid border, Crossing = dashed (spec.md §3.1).
          ctx.setLineDash(s.style === "crossing" ? [5, 4] : []);
          ctx.strokeStyle = s.style === "crossing" ? colors.crossing : colors.window;
          ctx.fillStyle = s.style === "crossing" ? colors.crossingFill : colors.windowFill;
          ctx.fillRect(x, y, w, h);
          ctx.strokeRect(x, y, w, h);
          break;
        }
        case "body": {
          // The PLAN of the entity — already plan coordinates, so the plane
          // projection that `project` applies to the other shapes is skipped.
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          for (const path of flatten(s.entity, 0.01)) {
            if (path.length < 2) continue;
            ctx.beginPath();
            path.forEach((q, i) => {
              const sp = worldToScreen(cam, q.x, q.y);
              if (i === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            });
            ctx.stroke();
          }
          break;
        }
        case "path3": {
          // The PLAN of a world line: drop Z, skip the plane projection.
          ctx.strokeStyle = colors.ghost;
          ctx.setLineDash([]);
          ctx.beginPath();
          s.points.forEach((q, i) => {
            const sp = worldToScreen(cam, q.x, q.y);
            if (i === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.stroke();
          break;
        }
        case "marker": {
          const p = worldToScreen(cam, s.at.x, s.at.y);
          ctx.setLineDash([]);
          ctx.strokeStyle = colors.marker;
          ctx.lineWidth = 2;
          const r = 5;
          ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2);
          ctx.lineWidth = 1;
          break;
        }
      }
    }
    ctx.restore();
  }
}

/**
 * A ghost shape as the pane sees it.
 *
 * A CIRCLE and an ARC come back as ellipses, which is the same fact
 * `scene/project.ts` rests on: the projection of a circle on a tilted plane is
 * an ellipse, and previewing it as a circle would show a drafter a shape they
 * are not about to draw.
 */
function project(s: GhostShape, m: Mat): GhostShape {
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0) return s;
  const p = (q: Point): Point => applyToPoint(m, q);
  switch (s.kind) {
    case "line":
      return { kind: "line", a: p(s.a), b: p(s.b) };
    case "polyline":
      return { kind: "polyline", points: s.points.map(p), closed: s.closed };
    case "marker":
      return { kind: "marker", at: p(s.at) };
    case "circle":
      return {
        kind: "ellipse",
        ellipse: transformEllipse(
          { center: s.center, major: { x: Math.abs(s.radius), y: 0 }, ratio: 1 },
          m,
        ),
      };
    case "arc":
      return {
        kind: "ellipse",
        ellipse: transformEllipse(
          {
            center: s.center,
            major: { x: Math.abs(s.radius), y: 0 },
            ratio: 1,
            startParam: s.startAngle,
            endParam: s.endAngle,
          },
          m,
        ),
      };
    case "ellipse":
      return { kind: "ellipse", ellipse: transformEllipse(s.ellipse, m) };
    case "rect":
      // Already in plan — see the note on the variant.
      return s;
    case "body":
    case "path3":
      // In the world — see the note on the variant.
      return s;
  }
}

export interface GhostColors {
  ghost: string;
  marker: string;
  window: string;
  windowFill: string;
  crossing: string;
  crossingFill: string;
}

/**
 * Ghost a set of entities — **the one copy, and it is one copy on purpose.**
 *
 * ## ⛔⛔ THE DEFECT THIS FIXES
 *
 * It called `flatten`, which answers *"what PATH does this draw"* for TRIM,
 * FILLET, JOIN and the hatch boundary walker — and therefore returns **nothing**
 * for table, dimension, text, hatch, blockref, array, image, underlay and
 * viewport, deliberately and with a written reason per type. So **moving a table
 * previewed nothing at all**: measured, 0 px of ghost against 1,328 px in an
 * equal control band. It was reported by dragging one.
 *
 * ⚠⚠ `previewPaths` answers the *other* question — what does this look like —
 * by delegating to `plotPrimitives`, which already covers all twenty types. ⛔
 * **`flatten` is NOT widened**, because a table that flattens to its grid is a
 * table TRIM can cut.
 *
 * ## ⚠⚠ AND WHY IT MOVED HERE
 *
 * There were **two** of these, in `transformCommands.ts` and
 * `stretchArrayCommands.ts`, and the second one's comment called itself *"Ghost
 * helper shared with the transform commands"* — describing an intention as
 * though it were a fact. **They had already drifted**: the stretch copy was
 * missing the `consumedBy` skip, so STRETCH ghosted a consumed extrusion profile
 * as a duplicate outline at its base and MOVE did not.
 *
 * ⛔ Fixing the instance twice would have left the *family* intact and a third
 * copy free to appear. One exported function is the version of this that cannot
 * be half-fixed.
 */
export function ghostEntities(
  ghost: GhostBuffer,
  entities: readonly Entity[],
  drawing: Drawing,
  /**
   * ⚠ INSERT and XATTACH pass a coarser 0.05: they preview a whole block, which
   * may be hundreds of entities, and it is named here rather than defaulted away
   * so switching those call sites to this helper could not silently refine them.
   */
  tolerance: number = GHOST_TOLERANCE,
): void {
  // ⚠ Built once per preview frame rather than per entity: it is a handful of
  // closures against per-entity tessellation, so the cost is noise, and hoisting
  // it to the command would mean threading it through nine call sites.
  const ctx = previewContext(drawing, tolerance);
  for (const e of entities) {
    // A consumed profile is not drawn, so it is not ghosted either — otherwise
    // every extrusion previews with a duplicate outline at its base.
    if (e.consumedBy) continue;
    for (const span of previewPaths(e, tolerance, ctx)) {
      ghost.polyline(span, e.type === "polyline" && e.closed);
    }
  }
}
