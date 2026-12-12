import { t, tPlural } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { has2dPane } from "../../engine/render3d/currentView";
import {
  cornersToBounds,
  windowHasArea,
  type Bounds,
  type CenterMagnification,
  type Point,
} from "../../engine/viewport/camera";
import { usableBounds, type Drawing } from "../../engine/scene/drawing";
import { MODEL_SPACE } from "../../engine/scene/layout";
import {
  historyKey,
  historyKeyFor,
  viewHistoryFor,
  viewportView,
} from "../../engine/viewport/viewHistory";
import { replayInFlight } from "../replayState";
import { realtimeBegins, realtimeEnds } from "../../engine/viewport/realtimeZoom";
import type { CommandContext, CommandDef } from "../types";

/**
 * What an EMPTY Enter answers at ZOOM's first prompt: real-time zoom.
 *
 * ⚠ Not in the bracket list and not typable — other CAD programs offer it as the
 * prompt's `<real time>` default and nowhere else, and a keyword nobody can
 * type is not one the census of typed words should hold.
 */
const REAL_TIME = "RealTime";

/**
 * ZOOM (spec.md §2.2).
 *
 * The camera lives in the view, not the engine, so this command only publishes
 * intent — the view holds the transform and applies it. That separation is what
 * lets several views show the same drawing at different zooms.
 *
 * Marked transparent: zoom must run inside another command without cancelling it
 * (spec.md §4.3). Wheel and middle-drag already bypass the session entirely; this
 * is the typed route to the same behaviour.
 *
 * ## The options, against the classic list (2026-10-02)
 *
 * Window, Extents, In, Out and an absolute scale factor existed first. **All,
 * Center, Object and the relative scale `nX` landed on 2026-10-02** (approved
 * as cards ZOOM-1 to ZOOM-4). **Previous, `nXP` and real-time landed on
 * 2026-10-03** (by ruling) — Previous on a view history built for it,
 * `engine/viewport/viewHistory.ts`, since the 2D pane kept none, and real-time
 * behind an Enter at the first prompt, which used to cancel ZOOM.
 * Dynamic and the 3D Window stay queued in `plan.md`'s "ZOOM's classic
 * options" census.
 *
 * ⚠⚠ **`O` is OBJECT, as in other CAD programs** (decided 2026-10-02). Out also
 * starts with O, and the session's prefix rule refuses an ambiguous prefix, so
 * the prompt names `O` as a shortcut (`keywordShortcuts`). `OU` reaches Out.
 * Before Object existed `O` meant Out; `zoomOptions.test.ts` pins both.
 */
export const zoomCommand: CommandDef = {
  id: "view.zoom",
  title: "Zoom",
  aliases: ["zoom", "z"],
  transparent: true,

  async run(ctx) {
    // ⚠ Before the prompt, so EVERY option — the four added on 2026-10-02
    // included — is refused in a 3D pane before anything is asked.
    if (refusedWithout2dPane(ctx)) return;

    /**
     * ⚠ `acceptsPoint`: a PICK or a typed coordinate at this prompt is the
     * window's first corner — the classic bare corner, *"Specify corner of
     * window, enter a scale factor, or"* — while a bare number stays the scale
     * factor it always was. The pane snaps for it because the session says a
     * pick answers it (`pickIsAnswer`).
     *
     * ⚠ `acceptsTimes`: `2x` is the RELATIVE scale, `nX` — the current
     * magnification doubled — where a bare `2` is the absolute one.
     *
     * ⚠ `acceptsTimesPaper`: `2xp` is `nXP`, relative to PAPER — an activated
     * viewport's plot scale. A parser of its own, and a result of its own, so
     * `2xp` can never arrive here as `2x`.
     */
    const res = await ctx.getValue({
      prompt: t("zoom.prompt.cornerOrScale"),
      // ⚠ `P` alone reaches Previous: no other keyword here starts with P, so
      // the prefix rule needs no shortcut for it.
      keywords: ["All", "Center", "Extents", "In", "Out", "Previous", "Window", "Object"],
      keywordShortcuts: { O: "Object" },
      acceptsPoint: true,
      acceptsTimes: true,
      acceptsTimesPaper: true,
      emptyKeyword: REAL_TIME,
    });

    if (res.kind === "point") {
      await zoomWindow(ctx, res.point);
      return;
    }

    if (res.kind === "times") {
      if (!positiveFactor(ctx, res.factor)) return;
      bus.emit("view:zoomBy", res.factor);
      return;
    }

    if (res.kind === "timesPaper") {
      zoomPaper(ctx, res.factor);
      return;
    }

    if (res.kind === "keyword") {
      switch (res.keyword) {
        case REAL_TIME:
          await zoomRealtime(ctx);
          return;
        case "All":
          zoomAll(ctx);
          return;
        case "Center":
          await zoomCenter(ctx);
          return;
        case "Extents":
          if (!ctx.drawing.count) {
            ctx.echo(t("zoom.refuse.empty"));
            return;
          }
          bus.emit("view:command", "extents");
          return;
        case "In":
          bus.emit("view:command", "zoomIn");
          return;
        case "Out":
          bus.emit("view:command", "zoomOut");
          return;
        case "Previous":
          zoomPrevious(ctx);
          return;
        case "Window":
          await zoomWindow(ctx, null);
          return;
        case "Object":
          await zoomObject(ctx);
          return;
      }
      return;
    }

    if (res.kind === "value") {
      if (res.value <= 0) {
        ctx.echo(t("zoom.validate.positive"), "error");
        return;
      }
      bus.emit("view:setZoom", res.value);
    }
  },
};

/**
 * A factor (`nX`) must be a positive number, and is refused with the sentence
 * the absolute scale already used — the same rule, so the same words.
 */
function positiveFactor(ctx: CommandContext, factor: number): boolean {
  if (factor > 0 && Number.isFinite(factor)) return true;
  ctx.echo(t("zoom.validate.positive"), "error");
  return false;
}

/**
 * ZOOM's REAL-TIME mode (spec.md §2.2): Enter at the first prompt, then drag up
 * to zoom in and down to zoom out, about the pane's centre, until Enter keeps
 * the view or Esc goes back to where it began.
 *
 * The command holds a prompt open for the mode's lifetime and tells the pane
 * when it starts and how it ends (`view:realtime`); the pane does the drag
 * (`engine/viewport/realtimeZoom.ts`). Any typed answer ends it as Enter does —
 * the view is kept, and what was typed is not run.
 *
 * ⚠⚠ **What Enter did before (measured 2026-10-03): it CANCELLED ZOOM** — the
 * prompt had no default, so an empty answer fell through to `cancel()` and ZOOM
 * returned having done nothing. **A MACRO can depend on that**: MACRO replays
 * typed lines, an empty Enter is one (`commandLog` keeps it as an input), and a
 * recorded `ZOOM` + Enter would now park the replay in a mode that eats its next
 * line. So under a replay Enter keeps its old meaning, and ZOOM ends unmoved.
 * The bridge driver (`bridge/driver.ts`) does NOT get that exception — an agent
 * answering `""` enters the mode and ends it with another `""` or a cancel,
 * which its run record shows as a prompt like any other.
 */
async function zoomRealtime(ctx: CommandContext): Promise<void> {
  if (replayInFlight()) return;
  // ⚠ Recorded per DRAWING before the pane hears of it, and released however the
  // prompt ends — a throw included — so a pane that missed the end event can
  // still tell its mode is over (`realtimeRunning`).
  const id = ctx.drawing.id;
  realtimeBegins(id);
  bus.emit("view:realtime", "start");
  let kept = false;
  try {
    const r = await ctx.getString({ prompt: t("zoom.prompt.realtime"), defaultValue: "" });
    kept = r.kind !== "cancelled";
  } finally {
    realtimeEnds(id);
    bus.emit("view:realtime", kept ? "keep" : "cancel");
  }
}

/**
 * ZOOM `nXP` (spec.md §2.2, §9): the activated viewport's plot scale set to
 * `n` paper units per model unit — `1/48xp` is the quarter-inch scale — about
 * the window's centre, which is the viewport's TARGET, so the target is kept.
 *
 * ⚠⚠ **Written on the ENTITY, exactly, not through the pane's camera.** The
 * pane would reach the same scale as `(paper × n) / paper`, which is `n` give or
 * take the last bit — and a plot scale is a number a drafter reads back in
 * `VPSCALE` and that a sheet plots at. This is the same `setViewportWindow`
 * every pane gesture inside the window ends in, handed the exact number.
 *
 * ⛔ Refused in words outside an activated viewport — on a sheet, in model
 * space — because "relative to paper" has no paper to be relative to, and on a
 * LOCKED one, because guarding its scale is all a lock is for (§9). ⚠ Not the
 * pane's fallback of moving the sheet instead: the sheet has no plot scale, so
 * that fallback would be a zoom the drafter did not ask for.
 *
 * Recorded for ZOOM Previous like any other change, in the window's own stack.
 */
function zoomPaper(ctx: CommandContext, n: number): void {
  if (!positiveFactor(ctx, n)) return;
  const d = ctx.drawing;
  const v = d.activeViewportEntity();
  if (!v) {
    ctx.echo(t("zoom.refuse.paperNeedsViewport"), "error");
    return;
  }
  if (v.locked) {
    ctx.echo(t("zoom.refuse.paperLocked"), "error");
    return;
  }
  const before = viewportView(v);
  if (!d.setViewportWindow(v.id, v.target, n)) return;
  viewHistoryFor(d.id).note(
    historyKey(d.activeSpace, v.id),
    before,
    viewportView({ id: v.id, target: v.target, scale: n }),
  );
}

/**
 * ZOOM Window: two corners, a rubber-band rectangle between them, and the pane
 * fits what they enclose — whole, centred, the pane's aspect choosing the tight
 * axis (`camera.ts`'s `zoomWindow`).
 *
 * `first` is the corner already given at ZOOM's own prompt, or null when the
 * drafter typed `W` and has not given one yet.
 *
 * ⚠ The corners are in whatever space the pointer is reading — model, a sheet's
 * paper, or the model through an activated viewport (§9). The command does not
 * need to know which: the pane that reads the pointer is the pane that fits the
 * window, through the same camera (`zoomWindowThrough`).
 */
async function zoomWindow(ctx: CommandContext, first: Point | null): Promise<void> {
  let a = first;
  if (!a) {
    const r = await ctx.getPoint({ prompt: t("prompt.firstCorner") });
    if (r.kind !== "point") return;
    a = r.point;
  }
  const from = a;
  const outline = (p: Point): Point[] => [
    { x: from.x, y: from.y },
    { x: p.x, y: from.y },
    { x: p.x, y: p.y },
    { x: from.x, y: p.y },
  ];
  const r = await ctx.getPoint({
    prompt: t("prompt.oppositeCorner"),
    // A base, so `@dx,dy` measures from the first corner — the same as RECTANG.
    basePoint: from,
    // A closed outline rather than §3.1's marquee `rect`, which is chrome the 2D
    // pane alone draws: this reaches the 3D panes' `paths()` too, so a corner
    // picked in a four-up quadrant still shows what it is framing.
    onPreview: (p, ghost) => ghost.polyline(outline(p), true),
  });
  if (r.kind !== "point") return;

  const b = cornersToBounds(from, r.point);
  // ⚠ The SAME predicate the fit refuses on, so the sentence and the no-op
  // cannot disagree about which windows exist.
  if (!windowHasArea(b)) {
    ctx.echo(t("zoom.refuse.noArea"), "error");
    return;
  }
  bus.emit("view:zoomWindow", b);
}

/** The smallest box holding both, either of which may be absent. */
function union(a: Bounds | null, b: Bounds | null): Bounds | null {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/**
 * What ZOOM All frames: everything in the edit space, plus the drawing's
 * LIMITS where the edit space has any.
 *
 * ## What "the limits" are in Draft — defined here, honestly
 *
 * The classic All is the extents together with the drawing limits. Draft HAS a
 * limits rectangle — §2.3's grid limits, set by `LIMITS` and stored on the
 * drawing (`Drawing.gridLimits`) — so that is the rectangle All adds, and three
 * decisions follow from what it is:
 *
 * - ⚠ **Counted whether it is ON or OFF.** `LIMITS OFF` stops CONFINING the
 *   grid and keeps the rectangle (the drawing's own note: a drafter toggling it
 *   must not lose the boundary they typed). It is still the site, so All still
 *   shows it — as the classic All does, whose limits never depended on the
 *   limit CHECK being on.
 * - ⚠ **Model coordinates only.** The rectangle is two points in the model's
 *   world, so it joins the box in model space and through an activated
 *   viewport (§9, where the edit space is the model) — and NOT on a sheet,
 *   where those numbers would be paper millimetres they never meant.
 * - **On a sheet, All is the sheet's extents**, which already include the whole
 *   paper (`Drawing.extents`): Draft keeps no separate paper limits, and the
 *   page is the rectangle the classic paper-space limits default to anyway.
 *
 * Null when there is nothing at all to frame.
 */
export function zoomAllBounds(drawing: Drawing): Bounds | null {
  const editsModel = drawing.activeSpace === MODEL_SPACE || drawing.activeViewport !== null;
  const lim = editsModel ? drawing.gridLimits : null;
  const limits = lim ? { minX: lim.minX, minY: lim.minY, maxX: lim.maxX, maxY: lim.maxY } : null;
  return union(drawing.extents(), limits);
}

/**
 * ZOOM All: `zoomAllBounds`, framed exactly as EXTENTS frames — the same margin
 * and the same camera, through `view:fitBounds`.
 *
 * ⚠ The implausible-coordinates note EXTENTS gives (§13.2) is given here too:
 * All is built on the same `extents()`, so it leaves out the same objects, and
 * a loss is reported where it is observable.
 */
function zoomAll(ctx: CommandContext): void {
  const b = zoomAllBounds(ctx.drawing);
  if (!b) {
    // ⚠ Two sentences, because "the drawing is empty" is false for a drawing
    // whose every object is frozen or a construction line — both are left out
    // of the extents, and saying "empty" would send the drafter looking for a
    // loss that did not happen.
    ctx.echo(t(ctx.drawing.count ? "zoom.refuse.allNoExtent" : "zoom.refuse.empty"));
    return;
  }
  bus.emit("view:fitBounds", b);
  const left = ctx.drawing.implausible();
  if (left.length) ctx.echo(tPlural("view.note.implausibleCoords", left.length), "info");
}

/**
 * ZOOM Center: a centre point, then a height of world to show or a factor on
 * the current magnification (`2X`).
 *
 * ⚠ A bare number is a HEIGHT here, not the absolute scale it is at ZOOM's
 * first prompt — the classic option's meaning, and the prompt says so.
 * ⚠ No `<current>` default: a command has no camera, so it cannot know the
 * height on screen to offer one. `1X` re-centres without changing the zoom.
 */
async function zoomCenter(ctx: CommandContext): Promise<void> {
  const c = await ctx.getPoint({ prompt: t("zoom.prompt.center") });
  if (c.kind !== "point") return;
  const centre = c.point;
  const m = await ctx.getValue({
    prompt: t("zoom.prompt.magnificationOrHeight"),
    acceptsTimes: true,
  });
  let mag: CenterMagnification;
  if (m.kind === "times") {
    if (!positiveFactor(ctx, m.factor)) return;
    mag = { factor: m.factor };
  } else if (m.kind === "value") {
    if (!(m.value > 0)) {
      ctx.echo(t("zoom.validate.heightPositive"), "error");
      return;
    }
    mag = { height: m.value };
  } else {
    return;
  }
  bus.emit("view:zoomCenter", { centre, mag });
}

/**
 * ZOOM Object: the selected objects' box, framed as EXTENTS frames the drawing.
 *
 * Each object is measured as it is SEEN (§8.8's `displayed`), as `extents()`
 * measures, and one whose box is not a set of coordinates — a construction line,
 * a misread astronomical one — is left out by the same `usableBounds` rule.
 * ⚠ When that leaves NOTHING, refuse in words: framing no box would be a zoom
 * that silently did not happen.
 */
async function zoomObject(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({ prompt: t("zoom.prompt.selectObjects"), useExisting: true });
  if (sel.kind !== "selection" || !sel.ids.length) return;
  let box: Bounds | null = null;
  let left = 0;
  for (const id of sel.ids) {
    const e = ctx.drawing.get(id);
    if (!e) continue;
    if (e.type === "xline") continue;
    // As `extents()` measures: what it DRAWS, in its own styles (`drawnBounds`).
    const b = ctx.drawing.drawnBounds(ctx.drawing.displayed(e));
    if (!usableBounds(b)) {
      left++;
      continue;
    }
    box = union(box, b);
  }
  if (!box) {
    ctx.echo(t("zoom.refuse.objectNoExtent"), "error");
    return;
  }
  bus.emit("view:fitBounds", box);
  if (left) ctx.echo(tPlural("view.note.implausibleCoords", left), "info");
}

/**
 * ZOOM Previous: the view before the last ZOOM or pan, and again, back through
 * the ten `viewHistory.ts` keeps — per space, and per viewport on a sheet.
 *
 * ⚠⚠ **Previous itself records nothing**, or the second `ZOOM P` would return
 * to the view the first one left. The entry is TAKEN here, and handed on by a
 * route that does not record: a viewport's view is written straight back onto
 * the entity (its own two fields, exact), and a pane's view goes to the pane as
 * `view:showView`, which sets the camera without passing through the recording
 * every other `view:*` event goes through.
 *
 * ⚠ The stack is the one the pane would record into NOW (`historyKeyFor`), so
 * `ZOOM P` inside an activated window steps back through that window's views,
 * and on the sheet around it through the sheet's.
 */
function zoomPrevious(ctx: CommandContext): void {
  const d = ctx.drawing;
  const prev = viewHistoryFor(d.id).previous(historyKeyFor(d));
  if (!prev) {
    ctx.echo(t("zoom.refuse.noPrevious"));
    return;
  }
  if (prev.kind === "viewport") {
    // ⚠ Refused only when the window has gone since — erased, or turned off.
    // A LOCKED one never reaches here: its key is the sheet's.
    if (!d.setViewportWindow(prev.id, prev.target, prev.scale)) ctx.echo(t("zoom.refuse.noPrevious"));
    return;
  }
  bus.emit("view:showView", { centre: prev.centre, halfHeight: prev.halfHeight });
}

/**
 * ⛔ Refuse — with a sentence — when no 2D pane is showing this drawing.
 *
 * Every ZOOM option is applied by the 2D pane and by nothing else: View3D
 * listens for none of them. So with the drawing's pane switched to 3D or to the
 * node graph, ZOOM used to prompt, take an answer, and change nothing. The 3D
 * pane zooms with the wheel; `3D` switches the pane back.
 *
 * ⚠ Asked BEFORE the prompt, so nobody picks two corners to be told no.
 */
function refusedWithout2dPane(ctx: CommandContext): boolean {
  if (has2dPane(ctx.drawing.id)) return false;
  ctx.refuse(t("zoom.refuse.no2dPane"));
  return true;
}

/** ZOOM EXTENTS as its own command, since it is the one people bind a key to. */
export const zoomExtentsCommand: CommandDef = {
  id: "view.zoomExtents",
  title: "Zoom Extents",
  aliases: ["zoomextents", "ze"],
  transparent: true,

  async run(ctx) {
    if (refusedWithout2dPane(ctx)) return;
    if (!ctx.drawing.count) {
      ctx.echo(t("zoom.refuse.empty"));
      return;
    }
    bus.emit("view:command", "extents");
  },
};
