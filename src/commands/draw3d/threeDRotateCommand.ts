import type { StringKey } from "../../i18n/catalog";
import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { rotationAbout, type Axis, type GizmoFrame } from "../../engine/render3d/gizmo";
import { place } from "../../engine/geometry/rigid";
import { getOperands, apply } from "./alignCommands";
import { chooseKeyword } from "./prompts";
import { worldToPlane } from "../../engine/scene/ucs";
import {
  applySubobjectEdit,
  askToSever,
  gizmoAnchorOf,
  resolveSelectedSubobject,
} from "./subobjectEdit";
import { KIND_LABEL } from "../../engine/render3d/subobjectSelection";
import type { SubobjectKind } from "../../engine/render3d/subobject";
import type { Point3 } from "../../engine/scene/solid";

/**
 * 3DROTATE — the gizmo, invoked as a command (spec.md §16.13).
 *
 * §16.13 lists it "for keyboard-driven use" and says it "takes an axis and an
 * angle", and being literally the gizmo is what makes it worth having beside
 * ROTATE3D rather than a second spelling of it:
 *
 *   - **Its centre is the GIZMO's origin**, through the same `gizmoAnchorOf` the
 *     pane draws the handles from. A command that worked out its own centre
 *     would turn a body about a point other than the one the handles sit on.
 *   - **Its axes are the GIZMO's frame**, which with a face sub-selected
 *     includes that face's own NORMAL — an axis ROTATE3D cannot say. §16.13
 *     records ROTATE3D's sloping axes as blocked on §16.6 having no way to pick
 *     a point off the construction plane; a selected face names one without
 *     picking anything.
 *   - **With a subobject sub-selected it turns the SUBOBJECT**, because that is
 *     what the gizmo does. It goes through the very function SOLIDEDIT's Rotate
 *     goes through, so the severing, the warning and the surviving selection
 *     cannot differ between them.
 *
 * **ROTATE3D keeps the arbitrary axis** — a point plus a direction, anywhere in
 * the drawing. The two are a clean split rather than an overlap: this one turns
 * things where they stand about the frame in front of you, that one turns them
 * about a line you describe.
 *
 * ⚠ **`3DROTATE` and `3R` used to run ROTATE3D**, which is worse than a missing
 * command: §15's table promises them for this, and a drafter typing `3R` got
 * something that behaves differently with nothing saying so. The registry's
 * no-shared-alias invariant is what will keep them apart from here.
 */

/** The gizmo's three handles, in its own colour order: X red, Y green, Z blue. */
const AXES = ["X", "Y", "Z"] as const;
const AXIS_OF: Record<string, Axis> = { X: 0, Y: 1, Z: 2 };

/**
 * What the frame's three directions ARE, when they are not the world's.
 *
 * The keywords stay X/Y/Z whatever the gizmo is aligned to, because they name
 * the first, second and third HANDLE and a drafter reads those off the colours.
 * What changes is the sentence beside them: a face's blue handle is its normal,
 * and saying so is the difference between an aligned gizmo being useful and
 * being mysterious.
 */
/**
 * ⚠ An explicit map, not a key built from the kind: a templated key is invisible
 * to the orphan sweep and would need a `TEMPLATED` entry, and every entry there
 * is a hole in that guard.
 */
const TURNED: Record<SubobjectKind, StringKey> = {
  face: "threeDRotate.echo.turnedFace",
  edge: "threeDRotate.echo.turnedEdge",
  vertex: "threeDRotate.echo.turnedVertex",
};

function frameNote(kind: string | null): { note: string; fallback: string } {
  if (kind === "face") return { note: t("threeDRotate.note.face"), fallback: "Z" };
  if (kind === "edge") return { note: t("threeDRotate.note.edge"), fallback: "X" };
  if (kind === "vertex") {
    // A point has no direction, so its frame is the world's (§16.13). Said out
    // loud, because a drafter who sub-selected a corner expecting an aligned
    // gizmo is owed the reason it looks the same as ever.
    return { note: t("threeDRotate.note.vertex"), fallback: "Z" };
  }
  return { note: "", fallback: "Z" };
}

export const threeDRotateCommand: CommandDef = {
  id: "draw3d.threedrotate",
  title: "3D Rotate",
  aliases: ["3drotate", "3r"],

  async run(ctx) {
    const sub = resolveSelectedSubobject(ctx.drawing);
    if (sub) {
      await rotateSubobject(ctx, sub);
      return;
    }

    const operands = await getOperands(ctx, t("threeDRotate.prompt.selectObjects"));
    if (!operands) return;

    // ⚠⚠ The SELECTION's centre, as the pane's gizmo takes it — not the
    // selection plus its hidden sources. A SWEEP's profile stays where it was
    // drawn, and counting it put this command's centre metres from the handles
    // it claims to be (fix/066-move-count-viewports).
    const anchor = gizmoAnchorOf(ctx.drawing, operands.selected, TOLERANCE);
    if (!anchor) {
      ctx.echo(t("threeDRotate.refuse.noExtent"), "error");
      return;
    }

    const turn = await askAxisAndAngle(ctx, anchor, null);
    if (!turn) return;

    const m = rotationAbout(anchor.origin, turn.axis, turn.angle, anchor.frame);
    if (!apply(ctx, operands.entities, m, "3D Rotate")) return;
    // What the drafter SELECTED: the hidden sources that came along are not
    // objects anybody can see.
    const n = operands.selected.length;
    ctx.echo(tPlural("threeDRotate.echo.turned", n, { axis: turn.name }));
  },
};

/**
 * The tessellation tolerance the anchor is measured at.
 *
 * The pane uses one derived from its zoom; a command has no camera, and this
 * only affects a curved body's bounding box by a sagitta. Fixed rather than
 * threaded through a prompt, and named so the reason is not lost.
 */
const TOLERANCE = 0.1;

/** Ask which handle, then how far. */
async function askAxisAndAngle(
  ctx: CommandContext,
  anchor: { origin: Point3; frame: GizmoFrame },
  kind: string | null,
): Promise<{ axis: Axis; angle: number; name: string } | null> {
  const { note, fallback } = frameNote(kind);
  const name = await chooseKeyword(ctx, t("threeDRotate.prompt.pickAxis", { note }), AXES, fallback);
  if (!name) return null;

  const angle = await ctx.getAngle({
    prompt: t("threeDRotate.prompt.angle"),
    measures: "turn",
    // The gizmo origin is a WORLD point; the prompt measures in the plane.
    basePoint: worldToPlane(ctx.drawing.ucs.current, anchor.origin).point,
  });
  if (angle.kind !== "angle") return null;
  if (Math.abs(angle.radians) < 1e-12) {
    ctx.echo(t("threeDRotate.refuse.zeroRotation"), "error");
    return null;
  }
  return { axis: AXIS_OF[name], angle: angle.radians, name };
}

/**
 * The subobject case — the gizmo's rotate mode with a face, edge or vertex
 * sub-selected.
 *
 * A VERTEX is refused rather than turned, and the reason is geometry rather than
 * effort: rotating a single point about an axis through ITSELF moves nothing at
 * all, so the command would appear to do nothing and would still have severed
 * the body's history to do it.
 */
async function rotateSubobject(
  ctx: CommandContext,
  sub: NonNullable<ReturnType<typeof resolveSelectedSubobject>>,
): Promise<void> {
  if (sub.ref.kind === "vertex") {
    ctx.echo(
      t("threeDRotate.refuse.vertexOnOwnAxis"),
      "error",
    );
    return;
  }
  if (!(await askToSever(ctx, sub.solid))) {
    ctx.echo(t("threeDRotate.echo.nothingChanged"));
    return;
  }

  const turn = await askAxisAndAngle(ctx, sub, sub.ref.kind);
  if (!turn) return;

  const m = rotationAbout(sub.origin, turn.axis, turn.angle, sub.frame);
  applySubobjectEdit(ctx, sub, (p) => place(p, m), `Rotate ${KIND_LABEL[sub.ref.kind]}`);
  // ⚠ A key per kind: the old form CAPITALISED a substituted noun to open a
  // sentence, which assumes the target language capitalises the same way and
  // that the noun even comes first there.
  ctx.echo(t(TURNED[sub.ref.kind], { axis: turn.name }));
}
