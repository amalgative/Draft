import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandContext, CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/scene/solid";
import {
  cornerGrip,
  faceMode,
  nextFaceGripMode,
  pushGrip,
  solidGrips,
  type FaceGripMode,
  type SolidGrip,
} from "../../engine/scene/solidGrips";
import { askToSever } from "./subobjectEdit";
import { hasHistory } from "../../engine/scene/meshEdit";
import { axisVector, type GizmoFrame } from "../../engine/render3d/gizmo";
import { IDENTITY, type Placement } from "../../engine/geometry/rigid";
import { placeEntities } from "./alignCommands";
import { mirrorEntity } from "../../engine/geometry/transform";
import { ucsFrame } from "../../engine/scene/ucs";
import {
  angleAbout,
  frameOf,
  gripGizmo,
  kindOf,
  naturalGizmo,
  rotationAxis,
  setGripGizmo,
  setGripKind,
  type GripGizmo,
} from "./gripGizmo";
import { tiltAbout } from "../../engine/scene/solid";
import { place as placeRigid } from "../../engine/geometry/rigid";

/**
 * A HOT GRIP on a solid, as a command — spec.md §6.11, §16.9, §16.13 (owner,
 * 2026-09-29; the GRIP GIZMO, 2026-09-30).
 *
 * ⚠⚠ **A command, not a pane gesture**, and that is the whole design. A solid's
 * grip measures a DISTANCE (or an angle, or a factor), and Draft already has one
 * prompt that does that with everything the owner asked for: the live preview
 * whose last frame is the commit (`GhostBuffer.body`), typed values, object snaps
 * and the 3D pane's tracking. A pane that dragged grips itself would be a second
 * implementation of all four.
 *
 * **The GRIP GIZMO** (§16.13) rides on it: while this runs, the 3D pane draws the
 * selection gizmo AT THE GRIP (`gripGizmo.ts`) and resolves the cursor under the
 * armed constraint — along an axis, in a plane, or free — before the prompt sees
 * it. Clicking a handle, or toggling the frame (Tab), answers the prompt with the
 * `Constraint` keyword, and this asks again under the new one.
 *
 * **Enter or Space cycles the mode** — §6.11's Stretch → Move → Rotate → Scale →
 * Mirror on a corner, radius or height grip; §16.9's Push/Pull → Extrude face →
 * Move face → Rotate face → Taper → Offset on a face grip — reached as the
 * prompt's EMPTY answer (`emptyKeyword`), each announced as `** STRETCH **`.
 *
 * ⚠ **Not registered.** It has no name a drafter types: it is the grip.
 */

/** The keyword an empty Enter or Space answers with — the mode cycle. */
const CYCLE = "Cycle";
/** The keyword the pane answers with when the constraint or frame changes. */
export const CONSTRAINT = "Constraint";

/** §6.11's modes on a point-like grip — a corner, a radius, a height. */
export const POINT_GRIP_MODES = ["stretch", "move", "rotate", "scale", "mirror"] as const;
export type PointGripMode = (typeof POINT_GRIP_MODES)[number];
type Mode = FaceGripMode | PointGripMode;

const MODE_LABEL: Record<Mode, StringKey> = {
  pushPull: "grip.mode.pushPull",
  extrudeFace: "grip.mode.extrudeFace",
  moveFace: "grip.mode.moveFace",
  rotateFace: "grip.mode.rotateFace",
  taper: "grip.mode.taper",
  offset: "grip.mode.offset",
  stretch: "grip.mode.stretch",
  move: "grip.mode.move",
  rotate: "grip.mode.rotate",
  scale: "grip.mode.scale",
  mirror: "grip.mode.mirror",
};

const nextMode = (face: boolean, m: Mode): Mode => {
  if (face) return nextFaceGripMode(m as FaceGripMode);
  const i = POINT_GRIP_MODES.indexOf(m as PointGripMode);
  return POINT_GRIP_MODES[(i + 1) % POINT_GRIP_MODES.length];
};

/** What an answer does to the body, for the preview and the commit alike. */
interface Outcome {
  modified: SolidEntity | null;
  created: SolidEntity | null;
}

/** The hot grip on body `solidId` whose id is `gripId`, as a command to run. */
export function solidGripCommand(solidId: string, gripId: string): CommandDef {
  return {
    id: "grip.solid",
    title: "Solid grip",
    aliases: [],
    async run(ctx) {
      const found = ctx.drawing.get(solidId);
      if (!found || found.type !== "solid") return;
      const solid = found;
      const grip = solidGrips(solid).find((g) => g.id === gripId);
      if (!grip) return;

      const face = grip.kind === "face";
      let mode: Mode = face ? "pushPull" : "stretch";
      // RULING 1: the natural constraint, armed; RULING 2: the face frame first.
      const natural = naturalGizmo(grip);
      const u = ucsFrame(ctx.drawing.ucs.current);
      const gizmo: GripGizmo = {
        origin: grip.at,
        faceFrame: natural.frame,
        worldFrame: [u.x, u.y, u.z] as GizmoFrame,
        useWorld: false,
        handle: natural.handle,
        kind: kindOf(mode),
      };
      setGripGizmo(gizmo);
      try {
        let announce = true;
        for (;;) {
          setGripKind(kindOf(mode));
          if (announce) ctx.echo(t("grip.echo.mode", { mode: t(MODE_LABEL[mode]).toUpperCase() }));
          announce = true;

          const outcome = await ask(ctx, solid, grip, mode, gizmo);
          if (outcome === "cycle") {
            mode = nextMode(face, mode);
            continue;
          }
          if (outcome === "constraint") {
            // A handle clicked or the frame toggled: ask again, same mode, quietly.
            announce = false;
            continue;
          }
          if (outcome === null) return; // Esc: nothing committed
          if (!outcome.modified && !outcome.created) {
            ctx.echo(t("solidGrip.refuse.insideOut"), "error");
            continue;
          }
          // A MESH edit of a body with a history severs it (§16.9), and asks
          // first, exactly as SOLIDEDIT and PRESSPULL on a face do.
          const severs = outcome.modified?.primitive.kind === "boolean" && hasHistory(solid);
          if (severs && !(await askToSever(ctx, solid))) return;
          if (outcome.modified) ctx.modify([solid], [outcome.modified], "Grip edit");
          // ⚠ PLACED: the new body is built from the solid's own placement
          // (`prismFromFace`), so stamping it as new would lift it to ELEV or
          // re-place it on a tilted UCS (fix/066-tilted-ucs-solids).
          if (outcome.created) ctx.commit([{ ...outcome.created, id: ctx.nextId() }], "Extrude face", "placed");
          return;
        }
      } finally {
        setGripGizmo(null);
      }
    },
  };
}

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** The whole body placed rigidly — MOVE, ROTATE and SCALE (§16.13's `Placement`). */
function placedSolid(solid: SolidEntity, m: Placement): SolidEntity | null {
  return placeEntities([solid], m)[0] as SolidEntity;
}

/**
 * One prompt for the grip in its current mode and constraint. Returns what the
 * answer does, "cycle" for Space/Enter, "constraint" when the pane changed the
 * constraint, or null for Esc.
 *
 * ⚠ The preview and the commit call the SAME function with the SAME answer
 * (`result`), so the committed body is the last one previewed.
 */
async function ask(
  ctx: CommandContext,
  solid: SolidEntity,
  grip: SolidGrip,
  mode: Mode,
  gizmo: GripGizmo,
): Promise<Outcome | "cycle" | "constraint" | null> {
  const show = (o: Outcome, ghost: import("../ghost").GhostBuffer) => {
    if (o.modified) ghost.body(o.modified);
    if (o.created) ghost.body(o.created);
  };
  const keyword = (k: string) => (k === CYCLE ? "cycle" : k === CONSTRAINT ? "constraint" : null);
  const base = { x: grip.at.x, y: grip.at.y };
  const o = grip.at;
  const f = frameOf(gizmo);
  const h = gizmo.handle;
  const face = grip.kind === "face";

  // --- ROTATE (ruling 3: the ring grabbed is the axis) --------------------------
  if (mode === "rotate" || mode === "rotateFace") {
    const axis = rotationAxis(gizmo);
    let ref: Point3 | null = null;
    // Degrees, from where the cursor first met the ring — a RELATIVE turn, so the
    // body does not jump to whatever absolute angle the cursor happens to be at.
    const measure = (p: Point3) => {
      if (!ref) ref = p;
      return (angleAbout(o, axis, ref, p) * 180) / Math.PI;
    };
    const result = (deg: number): Outcome => {
      const rad = (deg * Math.PI) / 180;
      if (mode === "rotateFace") return faceMode(solid, grip, "rotateFace", rad, 0.1, axis, o);
      const m: Placement = rotationAboutAxis(o, axis, rad);
      return { modified: placedSolid(solid, m), created: null };
    };
    const r = await ctx.getDistance({
      prompt: t("solidGrip.prompt.angle"),
      basePoint: base,
      measure,
      emptyKeyword: CYCLE,
      validate: (v) => (v === 0 ? t("solid.validate.pushDistance") : null),
      onPreview: (v, _p, ghost) => {
        if (v) show(result(v), ghost);
      },
    });
    if (r.kind === "keyword") return keyword(r.keyword);
    if (r.kind !== "distance") return null;
    return result(r.value);
  }

  // --- SCALE: the cube; the factor is the cursor's distance from the grip -------
  if (mode === "scale") {
    let ref: number | null = null;
    const measure = (p: Point3) => {
      const d = Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z);
      if (ref === null) ref = d || 1;
      return d / ref;
    };
    const result = (k: number): Outcome =>
      k > 0
        ? { modified: placedSolid(solid, { ...IDENTITY, scale: k, move: { x: o.x * (1 - k), y: o.y * (1 - k), z: o.z * (1 - k) } }), created: null }
        : { modified: null, created: null };
    const r = await ctx.getDistance({
      prompt: t("solidGrip.prompt.scale"),
      basePoint: base,
      measure,
      emptyKeyword: CYCLE,
      validate: (v) => (v > 0 ? null : t("solid.validate.pushDistance")),
      onPreview: (v, _p, ghost) => {
        if (v > 0) show(result(v), ghost);
      },
    });
    if (r.kind === "keyword") return keyword(r.keyword);
    if (r.kind !== "distance") return null;
    return result(r.value);
  }

  // --- MIRROR: across the plane through the grip, normal to the armed axis ------
  if (mode === "mirror") {
    const n = h.kind === "axis" ? axisVector(h.axis, f) : h.kind === "plane" ? axisVector(h.normal, f) : axisVector(2, f);
    const result = (): Outcome => {
      // A plan mirror (§16.13: MIRROR works "in the construction plane"), so the
      // plane must stand upright — a horizontal normal. Upside-down is refused.
      if (Math.abs(n.z) > 1e-6) return { modified: null, created: null };
      const line = { x: o.x - n.y, y: o.y + n.x };
      return { modified: mirrorEntity(solid, base, line) as SolidEntity, created: null };
    };
    if (Math.abs(n.z) > 1e-6) ctx.echo(t("solidGrip.refuse.mirrorUpright"), "error");
    const r = await ctx.getPoint({
      prompt: t("solidGrip.prompt.mirror"),
      basePoint: base,
      emptyKeyword: CYCLE,
      onPreview: (_p, ghost) => show(result(), ghost),
    });
    if (r.kind === "keyword") return keyword(r.keyword);
    if (r.kind !== "point") return null;
    return result();
  }

  // --- MOVE, MOVE FACE: a displacement under the constraint ---------------------
  if (mode === "move" || mode === "moveFace") {
    const moved = (d: Point3): Outcome =>
      mode === "moveFace"
        ? faceMode(solid, grip, "moveFace", d)
        : { modified: placedSolid(solid, { ...IDENTITY, move: d }), created: null };
    if (h.kind === "axis") {
      // Along ONE axis: a typed number is a distance along it.
      const a = axisVector(h.axis, f);
      const r = await ctx.getDistance({
        prompt: t("solidGrip.prompt.moveTo"),
        basePoint: base,
        along: { origin: o, dir: a },
        emptyKeyword: CYCLE,
        validate: (v) => (v === 0 ? t("solid.validate.pushDistance") : null),
        onPreview: (v, _p, ghost) => {
          if (v) show(moved({ x: a.x * v, y: a.y * v, z: a.z * v }), ghost);
        },
      });
      if (r.kind === "keyword") return keyword(r.keyword);
      if (r.kind !== "distance") return null;
      return moved({ x: a.x * r.value, y: a.y * r.value, z: a.z * r.value });
    }
    const displacement = (p: { x: number; y: number }, z?: number): Point3 => ({
      x: p.x - o.x,
      y: p.y - o.y,
      // §16.2: a stated Z is where the grip goes; an unstated one keeps its height.
      z: z === undefined ? 0 : z - o.z,
    });
    const r = await ctx.getPoint({
      prompt: t("solidGrip.prompt.moveTo"),
      basePoint: base,
      emptyKeyword: CYCLE,
      onPreview: (p, ghost, z) => show(moved(displacement(p, z)), ghost),
    });
    if (r.kind === "keyword") return keyword(r.keyword);
    if (r.kind !== "point") return null;
    return moved(displacement(r.point, r.z));
  }

  // --- CORNER STRETCH: a point in the constraint --------------------------------
  if (grip.kind === "corner") {
    const r = await ctx.getPoint({
      prompt: t("solidGrip.prompt.corner"),
      basePoint: base,
      emptyKeyword: CYCLE,
      onPreview: (p, ghost) => {
        const m = cornerGrip(solid, grip, p);
        if (m) ghost.body(m);
      },
    });
    if (r.kind === "keyword") return keyword(r.keyword);
    if (r.kind !== "point") return null;
    return { modified: cornerGrip(solid, grip, r.point), created: null };
  }

  // --- A DISTANCE along the grip's own direction: Push/Pull, Extrude face,
  // Taper, Offset, and a radius or height Stretch. The cursor is constrained by
  // the gizmo; what the grip MEANS is still its distance along its direction.
  const result = (d: number): Outcome =>
    face ? faceMode(solid, grip, mode as FaceGripMode, d) : { modified: pushGrip(solid, grip, d), created: null };
  const r = await ctx.getDistance({
    prompt: t(face ? "solidGrip.prompt.distanceFace" : "solidGrip.prompt.distance"),
    basePoint: base,
    along: { origin: o, dir: grip.dir },
    emptyKeyword: CYCLE,
    validate: (v) => (v === 0 ? t("solid.validate.pushDistance") : null),
    onPreview: (d, _p, ghost) => {
      if (d) show(result(d), ghost);
    },
  });
  if (r.kind === "keyword") return keyword(r.keyword);
  if (r.kind !== "distance") return null;
  return result(r.value);
}

/** A turn of `angle` about an arbitrary world axis through `origin`. */
function rotationAboutAxis(origin: Point3, axis: Point3, angle: number): Placement {
  const rotation = tiltAbout(axis, angle);
  // The origin must stay where it is: turn it, and move back by what it moved.
  const moved = placeRigid(origin, { rotation, move: { x: 0, y: 0, z: 0 }, scale: 1 });
  return { rotation, move: sub(origin, moved), scale: 1 };
}

/** Exposed for the pane's key handler: is a grip gizmo up? */
export const gripIsHot = (): boolean => gripGizmo() !== null;
