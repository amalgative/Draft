import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import { profileBase, profileLoop, profileRefusal } from "../../engine/scene/profile";
import { getHeight, heightRule } from "./prompts";
import { applyTilt, isUpright, pressPullTop } from "../../engine/scene/solid";
import { WORLD_NORMAL } from "../../engine/geometry/plane";
import { islandNote, regionSolid } from "../../engine/scene/region";
import { refusePickOnTiltedPlane } from "../planeGuard";
import { extrusionFrom, profileHeightRule } from "./extrudeCommand";
import {
  askToSever,
  getFacePush,
  pushSelectedFace,
  resolveSelectedSubobject,
} from "./subobjectEdit";

/**
 * PRESSPULL — the fastest path from a plan to massing (spec.md §16.11).
 *
 * One pick and a distance, repeating until Escape: point at a closed outline and
 * it becomes a solid; point at a solid and its top face moves. §16.11 calls it "a
 * composition of the operations above", and that is literally how it is built —
 * the outline case constructs the same entity EXTRUDE constructs, through the
 * same function, so the associative history a press-pulled block gets is the one
 * an extruded block gets.
 *
 * It LOOPS, which is most of what makes it the fast path. A drafter massing a
 * plan does this to every room in turn, and a command that had to be re-invoked
 * between them would be EXTRUDE with fewer keystrokes rather than a different
 * way of working. Each pull is its own undoable step all the same.
 */
export const pressPullCommand: CommandDef = {
  id: "draw3d.presspull",
  title: "Press/Pull",
  aliases: ["presspull", "pp"],

  async run(ctx) {
    // §16.13's SELECTED FACE, which is this command's other door and the one
    // that section points at: "a selected face can be pushed or pulled (§16.11
    // already does the pulling)". It comes first because it needs no pick at
    // all — the face is already named, so asking the drafter to point at the
    // body again would be asking them to say something they have said.
    if (await pressSelectedFace(ctx)) return;

    // The command resolves a click against the 2D pane's PLAN, which is the same
    // coordinate as the construction plane only while that plane is flat. On a
    // tilted one the pick lands somewhere other than where the drafter pointed —
    // and the region search below is worse still, because §7.6's arrangement is
    // built from entity coordinates rather than from their projections.

    for (;;) {
      // ⚠⚠ **PRESSPULL keeps this refusal while TRIM, FILLET and DIVIDE lost it on
      // 2026-08-30, and the difference is the SEARCH rather than the pick.** Those
      // three pick an ENTITY, and converting the click to plan coordinates is
      // enough for that. This one asks §7.6's arrangement for the bounded AREA a
      // point falls inside, and that arrangement is built from entity coordinates
      // rather than projections — so on a tilted plane the pick can be corrected
      // and the search still answers about somewhere the drafter was not pointing.
      //
      // ⚠ Restored after being lifted with the other four: a test said so, and it
      // was right. Fixing the pick alone would have turned a refusal into a wrong
      // answer, which is the trade this whole guard exists to refuse.
      if (refusePickOnTiltedPlane(ctx, "PRESSPULL")) return;

      const pick = await ctx.getPoint({
        prompt: t("pressPull.prompt.pickArea"),
      });
      if (pick.kind !== "point") return;

      // The same world aperture SWEEP's path pick and LOFT's section picks use,
      // and for the same reason: a typed coordinate should not have to be exact
      // to the micron. A solid is picked by its plan OUTLINE, as everything in
      // Draft is (§5.3) — not by its interior.
      const found = ctx.drawing.pick(pick.point, 0.5);

      // Pointing AT something still means that thing, and the region search is
      // strictly what used to be "nothing at that point". Two reasons for that
      // ordering rather than preferring whichever is more useful. A click on an
      // object keeps its own actionable refusal — an open polyline that looks
      // closed is told to close itself, which a region answer would replace with
      // a fact about areas. And a click that picks nothing is at least the
      // pick aperture away from every visible edge, so it lies STRICTLY inside
      // whatever face contains it: the one case where "which region is this in"
      // has an unambiguous answer.
      if (!found) {
        if (!(await pullRegion(ctx, pick.point))) return;
        continue;
      }
      if (found.type === "solid") {
        if (!(await press(ctx, found))) return;
        continue;
      }
      if (!(await pull(ctx, found))) return;
    }
  },
};

/**
 * §16.13's selected FACE, pushed along its own normal.
 *
 * Returns true when it handled the invocation — which is whenever a FACE is
 * sub-selected, including when the drafter then cancels or refuses the severing
 * warning. Falling through to the pick loop after a refusal would answer "no"
 * with a prompt for a point, which reads as the command ignoring them.
 *
 * An EDGE or a VERTEX is deliberately NOT handled here and does not fall through
 * either: this command is called press/PULL, its whole vocabulary is a distance
 * along a normal, and an edge has no normal. `SOLIDEDIT` moves those, and the
 * message says so rather than silently starting to ask about areas.
 */
async function pressSelectedFace(ctx: CommandContext): Promise<boolean> {
  const sel = resolveSelectedSubobject(ctx.drawing);
  if (!sel) return false;
  if (sel.ref.kind !== "face") {
    ctx.echo(
      t("pressPull.refuse.noNormal", { kind: sel.ref.kind }),
      "error",
    );
    return true;
  }

  if (!(await askToSever(ctx, sel.solid))) {
    ctx.echo(t("pressPull.echo.nothingChanged"));
    return true;
  }
  // Typed or picked along the face's normal, previewed live (`getFacePush`).
  const d = await getFacePush(ctx, sel, t("pressPull.prompt.pullFace"));
  if (d.kind !== "distance") return true;
  await pushSelectedFace(ctx, sel, d.value, "Press/pull face");
  return true;
}

/**
 * Move a solid's top face. Returns false only when the drafter cancelled, which
 * ends the command rather than the step.
 */
async function press(ctx: CommandContext, solid: SolidEntity): Promise<boolean> {
  // The top's elevation, so a pick is measured from it: a Z picked on another
  // body's top is how far to press this one to MEET it (`getHeight`).
  const p = solid.primitive;
  const baseZ = solid.elevation ?? 0;
  const topZ = baseZ + ("height" in p && typeof p.height === "number" ? p.height : 0);
  // The top's plane in the WORLD — tilted with the body, if it is — so a picked
  // Z is measured in the UCS's terms, or along the top's normal (`heightRule`).
  // An upright body's normal is the world's EXACTLY, which `heightRule` compares.
  // ⚠ An EQUIVALENT mutant to the ulp, recorded rather than deleted: without the
  // guard the subtraction gives (0, 0, 1 ± ε), the "along" rule is taken, and it
  // measures the same height as the UCS rule to that ε. Kept so an upright body
  // takes the branch every upright body always took.
  const [[foot, up]] = applyTilt([[{ x: solid.at.x, y: solid.at.y, z: topZ }, { x: solid.at.x, y: solid.at.y, z: topZ + 1 }]], solid.at, baseZ, solid.tilt);
  const normal = isUpright(solid.tilt) ? WORLD_NORMAL : { x: up.x - foot.x, y: up.y - foot.y, z: up.z - foot.z };
  const rule = heightRule(ctx.drawing.ucs.current, normal, foot);
  const d = await getHeight(ctx, {
    prompt: t("pressPull.prompt.pullDistance"),
    base: solid.at,
    baseZ: rule.baseZ,
    along: rule.along,
    validate: (v) => (v === 0 ? t("solid.validate.pushDistance") : null),
    // The pressed body, through the function the commit uses. A refusal
    // (a sphere has no top) previews nothing, and the commit says why.
    bodies: (v) => {
      const next = pressPullTop(solid.primitive, v);
      return "refusal" in next ? [] : [{ ...solid, primitive: next.primitive }];
    },
    fresh: false,
  });
  if (d.kind !== "distance") return false;

  const next = pressPullTop(solid.primitive, d.value);
  if ("refusal" in next) {
    // Named rather than silently ignored: a drafter who pointed at a sphere has
    // to learn that a sphere has no face, not that the command is broken.
    ctx.echo(t("pressPull.refuse.cannotPress", { reason: next.refusal }), "error");
    return true;
  }
  ctx.modify([solid], [{ ...solid, primitive: next.primitive }], "Press/pull");
  ctx.echo(d.value > 0 ? t("pressPull.echo.facePulled") : t("pressPull.echo.facePressed"));
  return true;
}

/**
 * §16.11's BOUNDED AREA: mass the region the click fell inside.
 *
 * The half of PRESSPULL a plan actually needs. A plan drawn as overlapping walls
 * has rooms and not one closed outline in it, so until this existed the command
 * could only be used on geometry traced specially for it — which is the opposite
 * of "the fastest path from a plan to massing".
 *
 * The search is §7.6's, unchanged and shared: the smallest closed loop
 * containing the point, from whatever visible geometry encloses it. Nothing
 * about it needed to be about hatching.
 */
async function pullRegion(ctx: CommandContext, pick: Point): Promise<boolean> {
  const found = ctx.drawing.regionAt(pick);
  if ("refusal" in found) {
    // §7.6's own wording, which already names HPGAPTOL and the gap it is for —
    // the two ways a room fails to enclose a point are the same two whether the
    // drafter is filling it or massing it.
    ctx.echo(found.refusal, "error");
    return true;
  }
  const [loop, ...islands] = found.loops;

  // The same trigger list, read up front: the PREVIEW builds the same solid.
  const previewSources = ctx.drawing.regionSources([loop]);
  const h = await getHeight(ctx, {
    prompt: t("pressPull.prompt.height"),
    base: profileBase(loop),
    baseZ: ctx.drawing.currentElevation,
    bodies: (v) => [regionSolid("preview", loop, v, ctx.drawing.activeLayer, pick, previewSources)],
    fresh: true,
  });
  if (h.kind !== "distance") return false;

  // The same trigger list §7.6's pick-point hatch watches, through the same
  // accessor — "what can change this region" is a fact about the drawing, not
  // about whether it is being filled or massed.
  const sourceIds = ctx.drawing.regionSources([loop]);

  const solid = regionSolid(
    ctx.nextId(),
    loop,
    h.value,
    ctx.drawing.activeLayer,
    pick,
    sourceIds,
  );
  ctx.commit([solid], "Press/pull region");

  const note = islandNote(islands);
  if (note) ctx.echo(note, "error");
  ctx.echo(
    t("pressPull.echo.regionMade"),
  );
  return true;
}

/** Extrude a closed outline into a new solid. Returns false on cancel. */
async function pull(ctx: CommandContext, outline: Entity): Promise<boolean> {
  const why = profileRefusal(outline);
  if (why) {
    ctx.echo(t("profile.refuse.thatIs", { why }), "error");
    return true;
  }
  const loop = profileLoop(outline);
  if (!loop) {
    ctx.echo(t("profile.refuse.outlineDegenerate"), "error");
    return true;
  }

  // EXTRUDE's height prompt exactly — §16.11 makes this "the same associative
  // history", and it is the same shared prompt too — measured as EXTRUDE's is.
  const rule = profileHeightRule(ctx.drawing.ucs.current, outline, profileBase(loop));
  const h = await getHeight(ctx, {
    prompt: t("pressPull.prompt.height"),
    base: profileBase(loop),
    baseZ: rule.z,
    along: rule.along,
    bodies: (v) => [extrusionFrom(outline, loop, v, "preview").solid],
    fresh: false,
  });
  if (h.kind !== "distance") return false;

  const { solid, consumed } = extrusionFrom(outline, loop, h.value, ctx.nextId());
  ctx.modify([outline], [solid, consumed], "Press/pull");
  ctx.echo(
    t("pressPull.echo.outlineMade"),
  );
  return true;
}
