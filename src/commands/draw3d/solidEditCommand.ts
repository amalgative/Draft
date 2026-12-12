import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { blocked, needsSubobject } from "../availability";
import { get3d } from "./alignCommands";
import { chooseKeyword } from "./prompts";
import { getAxis } from "./rotate3dCommand";
import { tiltAbout, type Point3 } from "../../engine/scene/solid";
import { turn } from "../../engine/geometry/rigid";
import {
  applySubobjectEdit,
  askToSever,
  editedBody,
  getFacePush,
  pushSelectedFace,
  resolveSelectedSubobject,
  translate,
  type SelectedSubobject,
} from "./subobjectEdit";
import { KIND_LABEL, noSubobject } from "../../engine/render3d/subobjectSelection";
import type { SubobjectKind } from "../../engine/render3d/subobject";
import type { StringKey } from "../../i18n/catalog";

/**
 * SOLIDEDIT — what a selected subobject can have done to it (spec.md §16.13).
 *
 * §16.13 names four things for a face — "pushed or pulled, moved, rotated or
 * offset" — and one for an edge, and names no command for any of them. §11.1
 * requires one anyway: Ctrl+click is a pointer gesture, but PUSHING a face is an
 * executable action, and an action reachable only by dragging a handle is
 * untypeable, unbindable, unscriptable and invisible to anything driving Draft
 * that is not a hand. This project has now found that shape six times.
 *
 * **The conventional name**, per §0.1's rule that classic names stay reachable
 * from the command line. Its keywords are the conventional ones too, which is
 * what makes it guessable — a drafter who knows SOLIDEDIT knows Face and
 * Offset.
 *
 * **One command with keywords rather than four commands**, on the terms UNITS
 * and VISUALSTYLE already set: the prompt IS the dialog (§10), and four ids for
 * four ways of moving the same points would be four rows in §15's table for one
 * idea.
 */

/** The face operations §16.13 names. An edge and a vertex have only the one. */
const FACE_OPS = ["Push", "Move", "Rotate", "Offset"] as const;

export const solidEditCommand: CommandDef = {
  id: "draw3d.solidedit",
  title: "Solid Edit",
  aliases: ["solidedit"],
  unavailable: needsSubobject,

  async run(ctx) {
    if (blocked(solidEditCommand, ctx)) return;

    const sel = resolveSelectedSubobject(ctx.drawing);
    if (!sel) {
      // Reachable even though the predicate passed: the predicate reads the same
      // reference, but a body can be erased between a menu opening and a click.
      ctx.echo(noSubobject(), "error");
      return;
    }

    // Asked FIRST, before any geometry is gathered. A drafter who is going to
    // say no should say it in one keystroke rather than after picking two points.
    if (!(await askToSever(ctx, sel.solid))) {
      ctx.echo(t("solidEdit.echo.nothingChanged"));
      return;
    }

    const op =
      sel.ref.kind === "face"
        ? await chooseKeyword(ctx, t("solidEdit.prompt.faceOption"), FACE_OPS)
        : "Move";
    if (!op) return;

    if (op === "Push" || op === "Offset") {
      await push(ctx, sel, op);
      return;
    }
    if (op === "Move") {
      await move(ctx, sel);
      return;
    }
    await rotate(ctx, sel);
  },
};

/**
 * **Push and Offset are the same displacement, and that is worth saying rather
 * than shipping two words for one behaviour silently.**
 *
 * Other CAD programs distinguish them because they have a B-rep: offsetting a
 * face there rebuilds the faces around it analytically, so offsetting a
 * cylinder's side changes its radius while extruding it does something else.
 * Draft's bodies are meshes (§16.9), and on a PLANAR face the two are one move
 * along the normal. Both words are accepted because a drafter arriving from other
 * CAD programs will type either, and refusing one of them would teach nothing.
 */
async function push(ctx: CommandContext, sel: SelectedSubobject, op: string): Promise<void> {
  // Typed or picked along the face's normal, previewed live (`getFacePush`).
  const d = await getFacePush(
    ctx,
    sel,
    op === "Offset" ? t("solidEdit.prompt.offsetDistance") : t("solidEdit.prompt.pullDistance"),
  );
  if (d.kind !== "distance") return;
  await pushSelectedFace(ctx, sel, d.value, "Push face");
}

/** Move by a displacement, which §16.2's third ordinate makes fully 3D. */
async function move(ctx: CommandContext, sel: SelectedSubobject): Promise<void> {
  const a = await get3d(ctx, t("solidEdit.prompt.basePoint"));
  if (!a) return;
  const b = await get3d(ctx, t("solidEdit.prompt.secondPoint"), a.point);
  if (!b) return;

  const [from, to] = [a.world, b.world];
  const d: Point3 = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  if (Math.hypot(d.x, d.y, d.z) < 1e-12) {
    ctx.echo(t("solidEdit.refuse.samePoints"), "error");
    return;
  }
  // ⚠ The UNDO label stays canonical: `KIND_LABEL` is written into the version
  // log, and a log that reads differently per language is not one log.
  applySubobjectEdit(ctx, sel, translate(d), `Move ${KIND_LABEL[sel.ref.kind]}`);
  ctx.echo(t(MOVED[sel.ref.kind]));
}

/**
 * Rotate the face's points about an axis.
 *
 * The axis comes from ROTATE3D's own prompt, exported for this — the UCS's X, Y
 * or Z through a picked point, or two picked points. A second way to name an
 * axis would be a second place for §16.6's "no point off the construction plane
 * yet" to be forgotten.
 */
async function rotate(ctx: CommandContext, sel: SelectedSubobject): Promise<void> {
  const axis = await getAxis(ctx);
  if (!axis) return;
  // The turn an angle makes — one builder for the live preview and the commit.
  const turning = (radians: number) => {
    const q = tiltAbout(axis.direction, radians);
    return (p: Point3): Point3 => {
      const v = turn(
        { x: p.x - axis.through.x, y: p.y - axis.through.y, z: p.z - axis.through.z },
        q,
      );
      return { x: v.x + axis.through.x, y: v.y + axis.through.y, z: v.z + axis.through.z };
    };
  };
  const angle = await ctx.getAngle({
    prompt: t("solidEdit.prompt.angle"),
    measures: "turn",
    basePoint: axis.picked,
    // The turned body, live, as the cursor sweeps the angle.
    onPreview: (radians, _p, ghost) => {
      if (Math.abs(radians) < 1e-12) return;
      ghost.body(editedBody(sel, turning(radians)));
    },
  });
  if (angle.kind !== "angle") return;
  if (Math.abs(angle.radians) < 1e-12) {
    ctx.echo(t("solidEdit.refuse.zeroRotation"), "error");
    return;
  }

  applySubobjectEdit(ctx, sel, turning(angle.radians), "Rotate face");
  ctx.echo(t("solidEdit.echo.faceTurned", { axis: axis.label }));
}

/**
 * ⚠⚠ **An explicit map, not a key built from the kind** — `threeDRotate`'s
 * reasoning, and it is a guard rather than a style: *"a templated key is
 * invisible to the orphan sweep and would need a `TEMPLATED` entry, and every
 * entry there is a hole in that guard."*
 *
 * ⛔ **Three keys rather than one sentence with the noun substituted**, which is
 * what this replaced: `` `${cap(KIND_LABEL[kind])} moved.` ``. That form
 * capitalised a noun in TypeScript to start a sentence — assuming the target
 * language capitalises the same way AND that the noun starts the sentence there,
 * neither of which is ours to assume. The `cap` helper existed only for it and
 * went with it.
 */
const MOVED: Record<SubobjectKind, StringKey> = {
  face: "solidEdit.echo.movedFace",
  edge: "solidEdit.echo.movedEdge",
  vertex: "solidEdit.echo.movedVertex",
};
