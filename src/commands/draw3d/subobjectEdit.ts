import { t } from "../../i18n/t";
import { fmtLen } from "../format";
import type { CommandContext } from "../types";
import type { Drawing } from "../../engine/scene/drawing";
import { solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/scene/solid";
import { hasHistory, meshEdit } from "../../engine/scene/meshEdit";
import {
  refindSubobject,
  solidTopology,
  subobjectAnchor,
  subobjectPoints,
  type SolidTopology,
  type SubobjectRef,
} from "../../engine/render3d/subobject";
import {
  setSubobjectSelection,
  subobjectSelection,
} from "../../engine/render3d/subobjectSelection";
import { useSettingsStore } from "../../state/settingsStore";
import { WORLD_FRAME, type GizmoFrame } from "../../engine/render3d/gizmo";
import { buildWireframe } from "../../engine/render3d/wireframe";
import { solidKindTermOf } from "../../engine/scene/solidKindTerm";
import { solidKindName } from "./solidKindName";

/**
 * What every subobject edit shares (spec.md §16.13, §16.9).
 *
 * The pointer path (the gizmo, in `View3D`) and the typed path (SOLIDEDIT, and
 * PRESSPULL on a selected face) both come through here, which is the
 * `restoreNamedView` arrangement this project has now used four times: one
 * function, two doors. What would otherwise drift between them is not cosmetic —
 * it is whether the history was severed, whether the selection survived the
 * edit, and what the drafter was told.
 */

export interface SelectedSubobject {
  readonly ref: SubobjectRef;
  readonly solid: SolidEntity;
  readonly topo: SolidTopology;
  /** The topology points this edit moves. */
  readonly points: readonly number[];
  readonly origin: Point3;
  readonly frame: GizmoFrame;
}

/**
 * The selected subobject, resolved against the drawing as it stands now.
 *
 * Null covers three different things on purpose — nothing selected, the body
 * erased, the index naming a face that no longer exists — because a caller can
 * do nothing different about any of them, and the reason a drafter needs is
 * always the same sentence: Ctrl+click a face in the 3D pane.
 */
export function resolveSelectedSubobject(drawing: Drawing): SelectedSubobject | null {
  const ref = subobjectSelection();
  if (!ref) return null;
  const e = drawing.get(ref.entity);
  if (!e || e.type !== "solid") return null;
  const topo = solidTopology(e, ref.tolerance);
  const points = subobjectPoints(topo, ref.kind, ref.index);
  const anchor = subobjectAnchor(topo, ref.kind, ref.index);
  if (!points || !anchor) return null;
  return { ref, solid: e, topo, points, origin: anchor.origin, frame: anchor.frame };
}

/**
 * **Where the gizmo sits and which way it points**, for a given set of entities.
 *
 * ONE function, because §16.13's 3DROTATE is "the gizmo, invoked as a command":
 * a command that computed its own centre of rotation would turn a body about a
 * different point from the one the handles are drawn at, and the drafter would
 * see the gizmo jump. The pane and the command ask this the same question.
 *
 * With a subobject sub-selected — and its body among `entities` — the anchor is
 * that subobject's: a face's centroid with its NORMAL as the third direction, an
 * edge's midpoint with its direction as the first. Otherwise it is the
 * selection's own centre in world axes, which is what the gizmo always was.
 */
export function gizmoAnchorOf(
  drawing: Drawing,
  entities: readonly Entity[],
  tolerance: number,
): { origin: Point3; frame: GizmoFrame } | null {
  const sub = resolveSelectedSubobject(drawing);
  if (sub && entities.some((e) => e.id === sub.ref.entity)) {
    return { origin: sub.origin, frame: sub.frame };
  }
  if (!entities.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  const expand = (x: number, y: number, z: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  const b = buildWireframe(entities, { tolerance, colorOf: () => "#fff" }).bounds;
  if (b) {
    expand(b.minX, b.minY, b.minZ);
    expand(b.maxX, b.maxY, b.maxZ);
  }
  // Smooth solids (e.g. FILLETSOLID with tangent rounds, spheres, tori) can have empty crease
  // wireframes; include their solid mesh vertices so gizmo and 3DROTATE always find their center.
  for (const e of entities) {
    if (e.type !== "solid") continue;
    for (const face of solidFacesOf(e, tolerance)) {
      for (const p of face) expand(p.x, p.y, p.z);
    }
  }
  if (minX === Infinity) return null;
  return {
    origin: {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      z: (minZ + maxZ) / 2,
    },
    frame: WORLD_FRAME,
  };
}

/**
 * §16.9's warning, and it is one sentence in one place because it is shown by
 * two surfaces that cannot both ask a question.
 */
export const severWarning = (solid: SolidEntity): string =>
  t(
    solid.primitive.kind === "extrusion"
      ? "subobject.warn.severProfile"
      : "subobject.warn.severParameters",
    // ⚠ The drafter's word for the kind (`solidKindName`), never the id — it
    // was `solid.primitive.kind` here, so French read "(cylinder)".
    { kind: solidKindName(solidKindTermOf(solid.primitive)) },
  );

/**
 * Ask before severing (spec.md §16.9).
 *
 * **"Once" is read as "until you say don't tell me again"**, which is the
 * reading the second half of §16.9's sentence forces: a warning shown exactly
 * once ever and never again cannot be recovered by a drafter who dismissed it in
 * their first week, and the section asks for "the option to suppress" rather than
 * for automatic suppression. `Always` is that option; `SEVERWARN` brings it back.
 *
 * A body that has already been severed asks nothing — it has no history left to
 * lose, so a prompt would be a question with one honest answer.
 */
export async function askToSever(ctx: CommandContext, solid: SolidEntity): Promise<boolean> {
  if (!hasHistory(solid)) return true;
  if (!useSettingsStore.getState().drafting.warnOnSever) return true;

  const res = await ctx.getString({
    // No keyword list in the text: the session appends one from `keywords`.
    prompt: t("confirm.prompt.continueWithDefault", { warning: severWarning(solid), fallback: "No" }),
    keywords: ["Yes", "No", "Always"],
    defaultValue: "No",
    validate: () => t("confirm.validate.yesNoAlways"),
  });
  if (res.kind === "string") return res.value === "Yes";
  if (res.kind !== "keyword" || res.keyword === "No") return false;
  if (res.keyword === "Always") {
    useSettingsStore.getState().setDrafting({ warnOnSever: false });
    ctx.echo(t("subobject.echo.severWarnOff"));
  }
  return true;
}

/**
 * Move the selected subobject's points, as ONE undoable step.
 *
 * **The selection is re-found afterwards rather than cleared**, and that is what
 * makes pushing a face twice possible: the edit rebuilds the body as a mesh, so
 * every index into the old topology is meaningless, but the moved points are the
 * very numbers this function wrote — so the same face can be looked up exactly.
 * A face that has MERGED with a neighbour matches nothing, and the selection is
 * reported as gone, which is true.
 */
export function applySubobjectEdit(
  ctx: CommandContext,
  sel: SelectedSubobject,
  move: (p: Point3) => Point3,
  label: string,
): void {
  const next = editedBody(sel, move);
  ctx.modify([sel.solid], [next], label);

  const wanted = sel.points.map((i) => move(sel.topo.points[i]));
  // Re-read from the drawing rather than trusting `next`: a commit runs the
  // recompute pass, and what is stored is the only thing a later Ctrl+click will
  // be matched against.
  const stored = ctx.drawing.get(sel.ref.entity);
  if (!stored || stored.type !== "solid") {
    setSubobjectSelection(null);
    return;
  }
  const after = solidTopology(stored, sel.ref.tolerance);
  const found = refindSubobject(after, sel.ref.kind, wanted);
  setSubobjectSelection(found === null ? null : { ...sel.ref, index: found });
}

/**
 * The body a subobject edit WOULD leave — the one builder behind both the commit
 * (`applySubobjectEdit`) and every live preview of it, so the solid a drafter
 * commits is the one they were shown.
 */
export function editedBody(sel: SelectedSubobject, move: (p: Point3) => Point3): SolidEntity {
  return meshEdit(sel.solid, sel.topo, new Set(sel.points), move);
}

/** How a push of `distance` along the selected face's own normal moves a point. */
export function pushAlongNormal(sel: SelectedSubobject, distance: number): (p: Point3) => Point3 {
  const n = sel.topo.faces[sel.ref.index].normal;
  return translate({ x: n.x * distance, y: n.y * distance, z: n.z * distance });
}

/**
 * Ask how far to push the selected FACE — typed, or PICKED along the face's own
 * normal (`DistanceRequest.along`), with the pushed body and the normal shown
 * live in both panes (owner, 2026-09-29: preview the face and its normal).
 *
 * Shared by SOLIDEDIT's Push and Offset and by PRESSPULL on a selected face, for
 * the reason `pushSelectedFace` is: one behaviour reached three ways.
 */
export function getFacePush(ctx: CommandContext, sel: SelectedSubobject, prompt: string) {
  const n = sel.topo.faces[sel.ref.index].normal;
  return ctx.getDistance({
    prompt,
    basePoint: { x: sel.origin.x, y: sel.origin.y },
    along: { origin: sel.origin, dir: n },
    validate: (v) => (v === 0 ? t("solid.validate.pushDistance") : null),
    onPreview: (d, _p, ghost) => {
      if (!d || !Number.isFinite(d)) return;
      ghost.body(editedBody(sel, pushAlongNormal(sel, d)));
      // The NORMAL, from where the face was to where it is going.
      const o = sel.origin;
      ghost.line3(o, { x: o.x + n.x * d, y: o.y + n.y * d, z: o.z + n.z * d });
    },
  });
}

/** A translation, as `applySubobjectEdit` wants it. */
export const translate =
  (d: Point3) =>
  (p: Point3): Point3 => ({ x: p.x + d.x, y: p.y + d.y, z: p.z + d.z });

/**
 * Push or pull a selected FACE along its own outward normal.
 *
 * Shared by SOLIDEDIT's Push and Offset and by PRESSPULL, so §16.13's "a
 * selected face can be pushed or pulled (§16.11 already does the pulling)" is
 * one behaviour reached three ways rather than three implementations of it.
 *
 * **Along the face's own NORMAL**, which is the same measurement §16.11's
 * `pressPullTop` makes for a solid's top: positive grows the body and negative
 * shrinks it, whichever way the face happens to point. A drafter pressing the
 * underside of a slab means the same thing by "in" as one pressing its top.
 */
export async function pushSelectedFace(
  ctx: CommandContext,
  sel: SelectedSubobject,
  distance: number,
  label: string,
): Promise<void> {
  applySubobjectEdit(ctx, sel, pushAlongNormal(sel, distance), label);
  // Formatted as a LENGTH: a picked distance is not a round number, and
  // "33.64656474034178" is what the echo printed once a push could be picked.
  ctx.echo(
    distance > 0
      ? t("subobject.echo.facePulled", { distance: fmtLen(distance) })
      : t("subobject.echo.facePressed", { distance: fmtLen(Math.abs(distance)) }),
  );
}
