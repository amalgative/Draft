import { t } from "../../i18n/t";
import { fmtPoint3 } from "../format";
import { useSettingsStore } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import {
  constructionElevation,
  isTiltedUcs,
  isWorldUcs,
  rotatedAboutX,
  rotatedAboutY,
  rotatedAboutZ,
  ucsFrame,
  ucsFrom3Points,
  ucsFromAxes,
  ucsFromObject,
  withOrigin,
  worldPoint,
  WORLD_UCS,
  type Ucs,
} from "../../engine/scene/ucs";
import { isEdgeOn } from "../../engine/geometry/plane";
import { currentCamera } from "../../engine/render3d/currentView";
import { noSubobject } from "../../engine/render3d/subobjectSelection";
import { resolveSelectedSubobject } from "../draw3d/subobjectEdit";
import { viewDirection } from "../../engine/render3d/views";
import type { Point } from "../../engine/geometry/vec";
import type { CommandContext, CommandDef } from "../types";

/**
 * UCS — the user coordinate system (spec.md §16.3, closing §14 gap 2).
 *
 * The construction plane is what a UCS is FOR: it decides what typed
 * coordinates mean, which axes Ortho locks to, and where the grid is drawn. §2.4
 * has depended on it since it was written, and until now used world axes and
 * said so.
 *
 * **The plane can now TILT** (§16.1's entity plane, `plan.md` 4.10). Rotating
 * about X or Y is the first writer of an entity's normal, and 3point builds a
 * tilted frame whenever its three picks are not level — which is what it always
 * meant and could not express. FACE and VIEW remain unbuilt. Recorded in
 * spec.md §16.3.
 *
 * ⚠⚠ **FACE'S REASON WENT STALE, AND IT WAS A SENTENCE A DRAFTER READ — struck
 * 2026-08-14.** Both the header and the refusal below said Face *"needs 3D
 * subobject picking (§16.6), which selects whole solids rather than their
 * faces"*. **Every clause of that is now false**: `render3d/subobject.ts`
 * derives faces, edges and vertices, `subobjectSelection()` returns the current
 * one, `commands/availability.ts` and `draw3d/subobjectEdit.ts` already read it
 * from ordinary command code, and the section is §16.13.
 * ⚠ **The LIMIT is still real** — nothing adopts a face's frame as the UCS —
 * but it is no longer waiting on an input. `subobject.ts` even computes
 * `frameFromNormal`, which is the frame this would adopt.
 * ⚠ **VIEW's reason still holds** and was checked, not assumed: it wants the 3D
 * pane's camera, and a command still cannot reach into a pane.
 */
export const ucsCommand: CommandDef = {
  id: "view.ucs",
  title: "UCS",
  aliases: ["ucs", "uc"],

  async run(ctx) {
    const current = ctx.drawing.ucs.current;
    ctx.echo(describeMessage(current));

    const res = await ctx.getPoint({
      // The bare option is ORIGIN, as in other CAD programs: picking a point is the
      // commonest thing to want, so it needs no keyword at all.
      prompt: t("ucs.prompt.newOrigin"),
      keywords: ["World", "3point", "Object", "X", "Y", "Z", "Face", "View", "Previous", "Named", "?"],
    });

    if (res.kind === "point") {
      const next = withOrigin(current, world(ctx, current, res.point, res.z));
      ctx.drawing.setUcs(next);
      ctx.echo(describeMessage(next));
      return;
    }
    if (res.kind !== "keyword") return;

    switch (res.keyword) {
      case "World":
        ctx.drawing.setUcs(WORLD_UCS);
        ctx.echo(t("ucs.echo.nowWorld"));
        return;
      case "Previous":
        if (ctx.drawing.ucs.previous()) {
          ctx.drawing.setUcs(ctx.drawing.ucs.current);
          ctx.echo(describeMessage(ctx.drawing.ucs.current));
        } else {
          ctx.echo(t("ucs.refuse.noPrevious"), "error");
        }
        return;
      case "?":
        report(ctx);
        return;
      case "X":
      case "Y":
      case "Z":
        return rotate(ctx, current, res.keyword);
      case "Face":
        return fromFace(ctx);
      case "View":
        return fromView(ctx, current);
      case "3point":
        return threePoint(ctx);
      case "Object":
        return fromObject(ctx);
      case "Named":
        return named(ctx);
    }
  },
};

/**
 * Rotate the frame about one of its OWN axes — §16.3's X, Y and Z options.
 *
 * Z turns within the construction plane and leaves it where it is; X and Y TILT
 * it, which is what §16.1's entity plane made expressible. All three are one
 * prompt because they are one idea, and the asymmetry that remains is in the
 * reference angle rather than in the operation: a turn about Z is measured from
 * the frame's own X axis, so `UCS Z 30` means "turn this frame by thirty" rather
 * than "set X to thirty". X and Y have no such reference — there is no stored
 * angle for a tilt to be absolute against — so they are always a delta.
 */
async function rotate(ctx: CommandContext, current: Ucs, axis: "X" | "Y" | "Z"): Promise<void> {
  const a = await ctx.getAngle({
    prompt: t("ucs.prompt.rotationAngle", { axis }),
    // ⚠⚠ A TURN, so a typed angle is exactly what was typed and a pick is
    // measured from the frame's own X axis. It was read the other way, with the
    // frame's angle as a reference for Z and nothing for X and Y — so `UCS X 90`
    // on a frame at an angle of 30° tilted it 120°, and Enter at `UCS Z <0>`
    // (and a pick) took the frame's angle off twice: Enter set the frame's
    // angle to 0 instead of leaving it (fix/066-ucs-commands).
    measures: "turn",
    basePoint: originInPlane(current),
    defaultValue: 0,
  });
  if (a.kind !== "angle") return;
  const next =
    axis === "Z"
      ? rotatedAboutZ(current, a.radians)
      : axis === "X"
        ? rotatedAboutX(current, a.radians)
        : rotatedAboutY(current, a.radians);
  ctx.drawing.setUcs(next);
  ctx.echo(describeMessage(next));
  warnEdgeOn(ctx, next);
}

/**
 * A point result as a world position (§16.1) — point prompts answer in the
 * construction plane's frame, and a UCS origin is a place in the world.
 */
const world = (ctx: CommandContext, u: Ucs, p: Point, z?: number) =>
  worldPoint(u, p, constructionElevation(u, z ?? ctx.drawing.currentElevation));

/** The UCS origin as the current construction plane sees it. */
const originInPlane = (u: Ucs): Point => {
  const o = u.origin;
  return { x: o.x, y: o.y };
};

/**
 * §16.3's edge-on state, said as soon as it is entered rather than at the first
 * pick that fails.
 *
 * A drafter who has just turned the plane on edge has done it deliberately or by
 * a typo, and either way the useful moment to hear about it is now.
 */
function warnEdgeOn(ctx: CommandContext, u: Ucs): void {
  if (!isEdgeOn(u.normal)) return;
  ctx.echo(t("ucs.warn.edgeOn"), "error");
}

/** §16.3's 3point: origin, a point on +X, a point on the +Y side. */
async function threePoint(ctx: CommandContext): Promise<void> {
  const cur = ctx.drawing.ucs.current;
  const o = await ctx.getPoint({ prompt: t("ucs.prompt.newOriginPoint") });
  if (o.kind !== "point") return;
  const x = await ctx.getPoint({
    prompt: t("ucs.prompt.positiveX"),
    basePoint: o.point,
    onPreview: (p, ghost) => ghost.line(o.point, p),
  });
  if (x.kind !== "point") return;
  const y = await ctx.getPoint({
    prompt: t("ucs.prompt.positiveY"),
    basePoint: o.point,
    onPreview: (p, ghost) => {
      ghost.line(o.point, x.point);
      ghost.line(o.point, p);
    },
  });
  if (y.kind !== "point") return;

  const built = ucsFrom3Points(
    world(ctx, cur, o.point, o.z),
    world(ctx, cur, x.point, x.z),
    world(ctx, cur, y.point, y.z),
  );
  if ("refusal" in built) {
    ctx.echo(built.refusal, "error");
    return;
  }
  ctx.drawing.setUcs(built.ucs);
  ctx.echo(describeMessage(built.ucs));
  warnEdgeOn(ctx, built.ucs);
}

/**
 * §16.3's Face: adopt a sub-selected solid face, then offer to adjust it.
 *
 * ⚠⚠ **This option's refusal was struck as STALE on 2026-08-14 and the limit it
 * then named was real**: `render3d/subobject.ts` had derived faces for months,
 * but nothing adopted a face's frame as the UCS. This is that adoption, and it
 * adds no picking of its own — the face is the one Ctrl+click already
 * sub-selected in the 3D pane, resolved through the very function PRESSPULL,
 * SOLIDEDIT, 3DROTATE and the gizmo all resolve it through. **One resolution,
 * now five doors.**
 *
 * ⚠ `resolveSelectedSubobject` lives in `commands/draw3d/subobjectEdit` and is
 * pure engine logic — a `Drawing` in, engine types out. Its home is arguably
 * `engine/render3d/`, and `ui/View3D` already imports it across a wider
 * boundary than this does. NOT moved: six importers, and a refactor nobody
 * asked for.
 *
 * **A face's frame is already the right frame.** `subobjectAnchor` answers a
 * face with its centroid and `frameFromNormal(f.normal)`, so the normal and the
 * derived X arrive together and this passes both to the same general
 * constructor every other tilted option goes through.
 */
async function fromFace(ctx: CommandContext): Promise<void> {
  const sel = resolveSelectedSubobject(ctx.drawing);
  if (!sel) {
    // The shared sentence, which already names the gesture and is already
    // French. A second wording of one instruction is how two of them come to
    // disagree.
    ctx.echo(noSubobject(), "error");
    return;
  }
  if (sel.ref.kind !== "face") {
    ctx.echo(t("ucs.refuse.notAFace"), "error");
    return;
  }

  // `GizmoFrame` is [X, Y, Z]; for a face Z IS the normal.
  const adopted = ucsFromAxes(sel.origin, sel.frame[0], sel.frame[2]);
  if (!adopted) {
    ctx.echo(t("ucs.refuse.faceDegenerate"), "error");
    return;
  }
  // Annotated because the adjust loop below reassigns it: without this `next`
  // widens back to `Ucs | null` and every use inside the loop is an error.
  let next: Ucs = adopted;
  adopt(ctx, next);

  /**
   * §16.3's adjust keywords, offered until accepted.
   *
   * Each one re-reads the frame it is adjusting rather than accumulating a
   * transform, so Flip then Xrotate is the same as Xrotate then Flip applied to
   * what the drafter can see — and the plane is SET on every pass, because an
   * adjustment a drafter cannot see is an adjustment they cannot judge.
   */
  for (;;) {
    const a = await ctx.getString({
      prompt: t("ucs.prompt.faceAdjust"),
      keywords: ["Flip", "Xrotate", "Yrotate"],
      defaultValue: "",
    });
    if (a.kind !== "keyword") return;
    const f = ucsFrame(next);
    const turned =
      a.keyword === "Flip"
        ? // The SAME plane with its normal reversed: X is kept, so the frame a
          // drafter reads keeps its left-to-right and only Y and Z swap sense.
          // `canonicalNormal` snaps components but fixes no sign, and
          // `sameNormal` calls an opposite normal a different answer on purpose
          // -- so this is not silently a no-op.
          ucsFromAxes(next.origin, f.x, { x: -f.z.x, y: -f.z.y, z: -f.z.z })
        : a.keyword === "Xrotate"
          ? rotatedAboutX(next, Math.PI / 2)
          : rotatedAboutY(next, Math.PI / 2);
    if (!turned) {
      ctx.echo(t("ucs.refuse.faceDegenerate"), "error");
      return;
    }
    next = turned;
    adopt(ctx, next);
  }
}

/** Make a frame current and say so, with §16.3's edge-on notice. */
function adopt(ctx: CommandContext, u: Ucs): void {
  ctx.drawing.setUcs(u);
  ctx.echo(describeMessage(u));
  warnEdgeOn(ctx, u);
}

/**
 * §16.3's View: the construction plane parallel to the screen, origin kept.
 *
 * **The camera is not reached into — it is READ where the panes publish it.**
 * `currentCamera()` is `engine/render3d/currentView`, the same seam §16.4's
 * named views, `PLAN`, `ORBIT` and the view presets already take their camera
 * from. It answers in WORLD quantities (an azimuth, an elevation, a target),
 * never a three.js camera, which is why a command can hold it at all.
 *
 * ⚠⚠ **The reason this option carried for months was FALSE, not stale.** Its
 * refusal told a drafter *"a command cannot reach into a pane"*, and
 * `currentCamera()` had been exported since 2026-07-27 — in the very commit
 * that built §16.4, which `spec.md` §16.3 names as the precedent View "could
 * follow". THREE commands were already following it -- `PLAN`, `ORBIT` and the
 * view presets. **Five command modules read it today** (those three, `lightingCommands.ts`
 * for camera bookmarks, and this file). (MODULES, not commands: this file declares two commands and only one
 * of them calls it, and attributing a call to one declaration needs a parser.
 * The gate caught that distinction by failing 4-against-5 on its first run.)
 * (Counted by asking who CALLS `currentCamera`, not what file the call sites
 * live in: I wrote "four" first, from three call sites, which is the
 * count-of-one-thing-read-as-another this project keeps recording. ⚠ The
 * PRESENT-TENSE sentence is the one `docsAgree.test.ts` gates -- the historical
 * one before it cannot be computed from today's code, so it is not gated and a
 * reader should treat it as prose.) The 2026-08-14 comment
 * sweep struck the same class of stale sentence off FACE and recorded that
 * View's had been *"checked, not assumed"*; the check was wrong when it was
 * made, and nothing tested either refusal.
 *
 * **X is screen RIGHT**, which is `(-sin azimuth, cos azimuth, 0)`. That is
 * exactly perpendicular to the view direction at EVERY elevation — their dot
 * product cancels identically — including the poles, where `Wz x N` degenerates
 * and the arbitrary axis algorithm takes its other branch. Passing X explicitly
 * is therefore not belt-and-braces: on a top view it is the difference between
 * the frame a drafter sees and one turned by the pole branch's quarter turn.
 */
function fromView(ctx: CommandContext, current: Ucs): void {
  const cam = currentCamera(ctx.drawing.id);
  const next = ucsFromAxes(
    current.origin,
    { x: -Math.sin(cam.azimuth), y: Math.cos(cam.azimuth), z: 0 },
    // From the target TOWARD the camera, so the plane faces the drafter.
    viewDirection(cam),
  );
  // `ucsFromAxes` returns null on a degenerate normal or an X that IS the
  // normal, and neither is reachable from a camera: the direction is a unit
  // vector by construction and X is perpendicular to it identically. The
  // refusal exists so that a future camera shape cannot make this silently
  // do nothing.
  if (!next) {
    ctx.echo(t("ucs.refuse.cameraDegenerate"), "error");
    return;
  }
  // A front or side view gives a VERTICAL plane, which is edge-on to the plan
  // and the commonest thing this option is used for; `adopt` says so.
  adopt(ctx, next);
}

/** §16.3's Object: adopt a picked entity's own frame. */
async function fromObject(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({ prompt: t("ucs.prompt.selectObject") });
  if (sel.kind !== "selection") return;
  const e = sel.ids.map((id) => ctx.drawing.get(id)).find((x) => x !== undefined);
  if (!e) return;

  const built = ucsFromObject(e);
  if ("refusal" in built) {
    ctx.echo(t("ucs.refuse.cannotAlign", { reason: built.refusal }), "error");
    return;
  }
  ctx.drawing.setUcs(built.ucs);
  ctx.echo(describeMessage(built.ucs));
  warnEdgeOn(ctx, built.ucs);
}

/** §16.3's Named: save, restore, rename or delete. */
async function named(ctx: CommandContext): Promise<void> {
  const what = await ctx.getString({
    prompt: t("ucs.prompt.named"),
    keywords: ["Save", "Restore", "Delete"],
    defaultValue: "Save",
    validate: (v) =>
      /^(s|save|r|restore|d|delete)?$/i.test(v.trim()) ? null : t("ucs.validate.saveRestoreDelete"),
  });
  if (what.kind === "cancelled") return;
  const verb = (what.kind === "keyword" ? what.keyword : what.value).trim().toLowerCase();

  if (verb.startsWith("r") || verb.startsWith("d")) {
    const saved = ctx.drawing.ucs.list();
    if (!saved.length) {
      ctx.echo(t("ucs.refuse.noneSaved"), "error");
      return;
    }
    const which = await ctx.getString({
      prompt: t("ucs.prompt.whichOne", { names: saved.map((u) => u.name).join("/") }),
      validate: (v) =>
        saved.some((u) => u.name!.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("ucs.validate.noNamedUcs"),
    });
    if (which.kind !== "string") return;
    if (verb.startsWith("d")) {
      ctx.drawing.ucs.remove(which.value);
      ctx.echo(t("ucs.echo.deleted", { name: which.value.trim() }));
      return;
    }
    ctx.drawing.ucs.restore(which.value);
    ctx.drawing.setUcs(ctx.drawing.ucs.current);
    ctx.echo(describeMessage(ctx.drawing.ucs.current));
    return;
  }

  const name = await ctx.getString({
    prompt: t("ucs.prompt.nameForCurrent"),
    validate: (v) => {
      const n = v.trim();
      if (!n) return t("ucs.validate.nameEmpty");
      // `World` is what §16.3 calls the WCS and what `UCS World` restores;
      // letting a drafter save a different frame under it would make the way
      // back mean something else.
      if (n.toLowerCase() === "world") return t("ucs.validate.worldReserved");
      return null;
    },
  });
  if (name.kind !== "string") return;
  ctx.drawing.ucs.save(name.value.trim());
  ctx.drawing.setUcs(ctx.drawing.ucs.current);
  ctx.echo(t("ucs.echo.savedAs", { name: name.value.trim() }));
}

function report(ctx: CommandContext): void {
  const saved = ctx.drawing.ucs.list();
  ctx.echo(t("ucs.echo.current", { ucs: describeMessage(ctx.drawing.ucs.current) }));
  if (!saved.length) {
    ctx.echo(t("ucs.echo.noneSavedReport"));
    return;
  }
  for (const u of saved) ctx.echo(t("ucs.list.row", { name: u.name!, ucs: describeMessage(u) }));
}

/**
 * One line naming the frame, which is what makes it safe to type into.
 *
 * ⚠ Named `…Message` deliberately: it RESOLVES THE CATALOGUE itself, which is
 * exactly the case `echoInventory`'s naming allowance exists for (`filletMessage`,
 * `chamferMessage`). That is a naming convention doing load-bearing work — but
 * the name is true here, which is the test. `purgeBlock` was NOT renamed for
 * this, because it mutates and the name would have lied.
 */
function describeMessage(u: Ucs): string {
  if (isWorldUcs(u)) return t("ucs.describe.world");
  const deg = ((u.angle * 180) / Math.PI).toFixed(4).replace(/\.?0+$/, "");
  const origin = fmtPoint3(u.origin);
  // The NORMAL is named only when there is one worth naming. A drafter on the
  // plan does not need to be told the plane is the plan, and one who has just
  // tilted it needs to be told exactly that — the difference between the two is
  // the whole reason §16.3 asks for an icon that is visually distinct.
  const normal = fmtPoint3(u.normal);
  const key = isTiltedUcs(u)
    ? u.name
      ? "ucs.describe.namedTilted"
      : "ucs.describe.plainTilted"
    : u.name
      ? "ucs.describe.named"
      : "ucs.describe.plain";
  return t(key, { name: u.name ?? "", origin, deg, normal });
}

/**
 * UCSICON — the icon's visibility (spec.md §16.3).
 *
 * A toggle rather than the conventional ON/OFF/ORigin/Properties set: the origin
 * behaviour is not optional here (the icon sits at the origin, or in the corner
 * saying so), and there is nothing else about it worth a setting.
 */
export const ucsIconCommand: CommandDef = {
  id: "view.ucsicon",
  title: "UCS Icon",
  aliases: ["ucsicon"],

  async run(ctx) {
    const res = await ctx.getString({
      prompt: t("ucsIcon.prompt.show"),
      keywords: ["ON", "OFf"],
      defaultValue: "ON",
      validate: (v) => (/^(on|off?)?$/i.test(v.trim()) ? null : t("confirm.validate.onOrOff")),
    });
    if (res.kind === "cancelled") return;
    const on = !(res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase().startsWith("of");
    useSettingsStore.getState().setDrafting({ ucsIcon: on });
    bus.emit("theme:changed", undefined);
    ctx.echo(t(on ? "ucsIcon.echo.on" : "ucsIcon.echo.off"));
  },
};
