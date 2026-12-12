import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { currentCamera } from "../../engine/render3d/currentView";
import { paneStyle, styleTarget } from "../../engine/render3d/paneStyle";
import { useSettingsStore } from "../../state/settingsStore";
import { isWorldNormal, type Point3 } from "../../engine/geometry/plane";
import { WORLD_UCS, type Ucs } from "../../engine/scene/ucs";
import type { NamedView } from "../../engine/scene/namedView";
import { PRESET_VIEWS, type ViewAngles } from "../../engine/render3d/views";
import type { CommandContext, CommandDef } from "../types";

/**
 * PLAN — look straight at a coordinate frame (spec.md §16.4).
 *
 * §16.4 named this in §15's alias table and deferred it with its reason: "worth
 * having once §16.3's UCS can tilt — a top view of a tilted frame is how you get
 * back to drafting, and today no frame can tilt". Frames tilt now (§16.1's
 * entity plane), so this is the command that reason was waiting for.
 *
 * **It acts on the 3D PANE, and that is a divergence from other CAD programs.**
 * Their PLAN rotates the drafting view so the UCS XY plane lies flat on the screen.
 * Draft's 2D pane cannot: §16.1 makes it a fixed, parallel, top-down camera onto
 * the world, which is what keeps every hit-test, exporter and coordinate readout
 * in §1–§13 unchanged by 3D's arrival. Rotating it would trade all of that for
 * one command. So PLAN points the camera that CAN move, and says where it did.
 *
 * **It opens the 3D pane when it has to**, which VIEW's presets deliberately do
 * not — their rule is that opening a pane is `3D`'s job and a preset chosen with
 * no pane reaches nobody. PLAN is the exception because reaching nobody is its
 * whole failure mode: a drafter who has just tilted the construction plane and
 * typed PLAN has asked to SEE that plane, and no other surface can show it.
 */
export const planCommand: CommandDef = {
  id: "view.plan",
  title: "Plan",
  aliases: ["plan"],
  transparent: true,

  async run(ctx) {
    const res = await ctx.getValue({
      prompt: t("plan.prompt.which"),
      keywords: ["Current", "World", "Named"],
      defaultValue: 0,
    });
    // A bare Enter takes the default, which arrives as a VALUE rather than a
    // keyword — `PLAN` on its own is the whole command most of the time.
    const choice = res.kind === "keyword" ? res.keyword : res.kind === "value" ? "Current" : null;
    if (!choice) return;

    if (choice === "World") return apply(ctx, WORLD_UCS, t("plan.use.worldUcs"));
    if (choice === "Current") return apply(ctx, ctx.drawing.ucs.current, t("plan.use.currentUcs"));

    const saved = ctx.drawing.ucs.list();
    if (!saved.length) {
      ctx.echo(t("plan.refuse.noneSaved"), "error");
      return;
    }
    const which = await ctx.getString({
      prompt: t("plan.prompt.whichOne", { names: saved.map((u) => u.name).join("/") }),
      validate: (v) =>
        saved.some((u) => u.name!.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("ucs.validate.noNamedUcs"),
    });
    if (which.kind !== "string") return;
    const found = saved.find((u) => u.name!.toLowerCase() === which.value.trim().toLowerCase())!;
    return apply(ctx, found, t("plan.use.namedUcs", { name: found.name! }));
  },
};

/**
 * Where a camera has to sit to look straight down a normal.
 *
 * A "plan" of a frame is the view along its Z, so the camera goes on the +Z side
 * and looks back — which is the definition rather than a convention, and is why
 * this is arithmetic rather than a table. PLAN of the WORLD frame comes out as
 * §16.4's Top preset exactly, which is the check that the arithmetic is right.
 */
export function anglesLookingDown(normal: Point3): ViewAngles {
  const elevation = Math.asin(Math.max(-1, Math.min(1, normal.z)));
  // **At the POLE the azimuth is not a bearing, it is a ROLL**, and it has to
  // come from somewhere. A normal pointing straight up or down has no direction
  // in plan, so `atan2(0, 0)` would answer zero — which is a legal camera and
  // the wrong one: it lays the drawing on its side. §16.4's own Top and Bottom
  // presets already settle the question at −90°, which is what puts world +Y up
  // the screen (§16.1), so PLAN of a flat frame IS Top rather than a second
  // opinion about it.
  //
  // The discontinuity that leaves is real and unavoidable: approach flat from
  // one side and the roll tends to zero, but arrive exactly there and it is
  // −90°. The roll at the pole is genuinely undefined and every renderer picks a
  // convention; picking the one already in the presets is the least surprising.
  if (normal.x === 0 && normal.y === 0) {
    return { azimuth: PRESET_VIEWS[normal.z < 0 ? "bottom" : "top"].azimuth, elevation };
  }
  return { azimuth: Math.atan2(normal.y, normal.x), elevation };
}

function apply(ctx: CommandContext, u: Ucs, label: string): void {
  const camera = currentCamera(ctx.drawing.id);
  // Only the DIRECTION changes. The target, how much is visible, the UCS and the
  // visual style all come back as they are, so PLAN cannot be a way to lose your
  // place — `view:restore` applies a whole record, and everything but the two
  // angles is deliberately the record it already had.
  const view: NamedView = {
    ...camera,
    ...anglesLookingDown(u.normal),
    name: "",
    // The ACTIVE pane's style, like everything else PLAN preserves (§16.18).
    visualStyle:
      paneStyle(styleTarget(ctx.drawing.id)) ?? useSettingsStore.getState().drafting.visualStyle,
    ucs: ctx.drawing.ucs.current,
    space: ctx.drawing.activeSpace,
  };

  bus.emit("pane:open3d", undefined);
  bus.emit("view:restore", view);

  ctx.echo(t(isWorldNormal(u.normal) ? "plan.echo.done" : "plan.echo.done3d", { label }));
}
