import { entityTypeName } from "../../i18n/entityTypeName";
import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { blocked, needsSourceEdit } from "../availability";
import type { Drawing } from "../../engine/scene/drawing";
import { solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import { constructionElevation, worldPoint } from "../../engine/scene/ucs";
import type { Point } from "../../engine/geometry/vec";
import { chamferAgain } from "../../engine/scene/chamfer";
import { chamferRefusalMessage } from "./chamferCommand";

const SOLID_PICK_PAD = 0.5;

function pickSolidAtPoint(drawing: Drawing, point: Point, z?: number): SolidEntity | undefined {
  const u = drawing.ucs.current;
  const world = worldPoint(u, point, constructionElevation(u, z ?? drawing.currentElevation));
  let best: { solid: SolidEntity; dist2: number } | null = null;
  for (const e of drawing.all()) {
    if (e.type !== "solid" || e.consumedBy || !drawing.visible(e) || !drawing.selectable(e)) continue;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const face of solidFacesOf(e, 0.25)) {
      for (const p of face) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
    if (minX === Infinity) continue;
    if (
      world.x < minX - SOLID_PICK_PAD ||
      world.x > maxX + SOLID_PICK_PAD ||
      world.y < minY - SOLID_PICK_PAD ||
      world.y > maxY + SOLID_PICK_PAD
    ) {
      continue;
    }
    if (z !== undefined && (world.z < minZ - SOLID_PICK_PAD || world.z > maxZ + SOLID_PICK_PAD)) {
      continue;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    const dx = world.x - cx;
    const dy = world.y - cy;
    const dz = z !== undefined ? world.z - cz : 0;
    const dist2 = dx * dx + dy * dy + dz * dz;
    if (!best || dist2 < best.dist2) {
      best = { solid: e, dist2 };
    }
  }
  return best?.solid;
}

/**
 * SOURCE and SOURCECLOSE — editing what a solid was made from (spec.md §16.11).
 *
 * **The entry point everything associative in §16.11 and §16.12 was missing.**
 * Every operation solid keeps its profile, its path, its sections or its
 * operands, hidden and unselectable, and regenerates from them through §3.10's
 * graph — all of which was true, tested, and unreachable, because nothing put a
 * drafter into the state §16.11 says the source is "reached through".
 *
 * The state is a MODE, not geometry: it is not saved, not undoable, and survives
 * an undo of the edit made inside it, exactly as the current layer does. What it
 * changes is one answer — `Drawing.visible` and `.selectable` say yes to the
 * sources of the open solid — so every command that already respects those works
 * inside it without knowing it exists. MOVE, STRETCH, ERASE and the grips need
 * no special case, which is the whole reason consumption was expressed as a
 * predicate on the drawing rather than as a flag each command checks.
 *
 * **The solid stays drawn.** It re-forms as its outline is dragged, which is the
 * point of having built the association rather than baking the geometry — and it
 * is the first time in this project that a drafter can see the graph work.
 */
export const sourceEditCommand: CommandDef = {
  id: "draw3d.source",
  title: "Source Edit",
  aliases: ["source", "srcedit"],

  async run(ctx) {
    const pick = await ctx.getPoint({
      prompt: t("sourceEdit.prompt.selectObject"),
    });
    if (pick.kind !== "point") return;

    // The same world aperture SWEEP's path pick and LOFT's sections use, so a
    // typed coordinate reaches it (§3.4's reasoning); fall back to 3D solid bounds
    // so picks on shaded faces or smooth fillets also reach SOURCE.
    const found =
      ctx.drawing.pick(pick.point, 0.5) ??
      pickSolidAtPoint(ctx.drawing, pick.point, pick.z);
    if (!found) {
      ctx.echo(t("sourceEdit.refuse.nothingThere"), "error");
      return;
    }
    // Deliberately NOT restricted to solids. It was, when the only things that
    // consumed geometry were §16.11's operation solids — and §6.10's ARRAY then
    // became the second kind, which would have needed its own state for no
    // reason. The right question was never "is this a solid" but "did this
    // consume anything", and the answer to that is the empty check below.

    const sources = ctx.drawing.openSourceEdit(found.id);
    if (!sources.length) {
      // Every §16.10 primitive is its own definition — a box was not made from
      // anything, so there is nothing to open. Said plainly rather than leaving
      // the drafter in a mode where nothing appeared.
      ctx.drawing.openSourceEdit(null);
      // §16.11's REGION solid consumes nothing, and calling it a primitive would
      // be wrong in the way that matters: it is derived, it does follow its
      // inputs, and those inputs are the walls — which are already visible and
      // already editable, so there is no state to enter. Saying so is what
      // stops a drafter concluding the massing is frozen.
      if (
        found.type === "solid" &&
        found.primitive.kind === "extrusion" &&
        found.primitive.region
      ) {
        ctx.echo(
          t("sourceEdit.refuse.fromArea"),
          "error",
        );
        return;
      }
      ctx.echo(
        found.type === "solid"
          ? t("sourceEdit.refuse.primitive")
          : t("sourceEdit.refuse.notFromObject", { what: entityTypeName(found.type) }),
        "error",
      );
      return;
    }

    ctx.echo(
      tPlural("sourceEdit.echo.open", sources.length),
    );
    // ⚠ A chamfer made before records existed does not follow — said NOW,
    // before the drafter edits a source expecting it to (§16.13b).
    if (found.type === "solid" && found.primitive.kind === "chamfer" && !found.primitive.sourceFaces) {
      ctx.echo(t("chamferSolid.echo.sourceUnrecorded"));
    }
  },
};

/**
 * What a chamfer open for source edit did with the edit, as a sentence — or
 * null when it followed, or was never going to (said when SOURCE opened it).
 *
 * ⚠ The regenerate cannot say this itself: it runs inside the edit, where there
 * is nobody to tell (`Drawing.propagate`). Closing is where there is.
 */
export function chamferFollowNote(drawing: Drawing, openId: string | null): string | null {
  const e = openId ? drawing.get(openId) : undefined;
  if (!e || e.type !== "solid" || e.primitive.kind !== "chamfer") return null;
  const source = drawing.get(e.primitive.sourceId);
  if (!source || source.type !== "solid") return null;
  const again = chamferAgain(e.primitive, source.primitive);
  if (again.kind === "facesChanged") return t("chamferSolid.echo.facesChanged");
  if (again.kind === "refused") return t("chamferSolid.echo.notRebuilt", { reason: chamferRefusalMessage(again.refusal) });
  return null;
}

export const sourceCloseCommand: CommandDef = {
  id: "draw3d.sourceclose",
  title: "Close Source Edit",
  aliases: ["sourceclose", "srcclose"],

  unavailable: needsSourceEdit,

  async run(ctx) {
    if (blocked(sourceCloseCommand, ctx)) return;
    const note = chamferFollowNote(ctx.drawing, ctx.drawing.sourceEdit);
    ctx.drawing.openSourceEdit(null);
    // The selection goes with it: leaving a source selected after it has become
    // invisible again would arm the next command with something the drafter can
    // no longer see.
    ctx.drawing.setSelection([]);
    ctx.echo(t("sourceEdit.echo.closed"));
    if (note) ctx.echo(note);
  },
};
