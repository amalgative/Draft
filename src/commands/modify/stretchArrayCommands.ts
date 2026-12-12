import { t, tPlural } from "../../i18n/t";
import {
  boxCapture,
  polygonCapture,
  stretchEntities,
  stretchEntity,
  type Capture,
} from "../../engine/geometry/stretch";
import type { SelectionWindow } from "../../engine/scene/selectionWindow";
import {
  dot3,
  place,
  planeFrame,
  planProjection,
  type Point3,
} from "../../engine/geometry/plane";
import { applyToPoint } from "../../engine/geometry/mat";
import { ucsPlane } from "../../engine/scene/ucs";
import { translateEntityInWorld, stretchTwoPointOutOfPlane } from "../../engine/geometry/transform";
import { isZero, sub } from "../../engine/geometry/vec";
import { gripPoints, isOnWorldPlane, normalOf, type Entity } from "../../engine/scene/entity";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { CommandDef } from "../types";
import { ghostEntities } from "../ghost";

/**
 * STRETCH (spec.md §6.6).
 */

export const stretchCommand: CommandDef = {
  id: "modify.stretch",
  title: "Stretch",
  aliases: ["stretch", "s"],

  async run(ctx) {
    /**
     * STRETCH is the one command that needs the selection WINDOW, not just the
     * resulting ids: which vertices move depends on what the window captured
     * (spec.md §6.6).
     *
     * ⚠⚠ **A pre-selection is taken when it was SWEPT** (2026-10-30). This
     * refused every pre-existing selection, on the reasoning that it carried no
     * window — so a drafter who dragged a crossing window over the right half
     * of a plan and typed `S` was asked to select again, with their selection
     * still lit, and an Enter there stretched nothing and said nothing. The
     * selection now keeps the windows it was swept with, and a pre-selection
     * made without one — clicks, `ALL`, another command's — is set aside with
     * a sentence saying why, and the drafter is asked for a window.
     */
    const preselected = ctx.drawing.selected.size > 0;
    let sel = preselected
      ? await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true })
      : null;
    if (sel?.kind === "selection" && !sel.windows?.length) {
      ctx.echo(t("stretch.echo.preselectionNotSwept"));
      ctx.drawing.clearSelection();
      sel = null;
    }
    if (!sel) {
      ctx.echo(t("stretch.prompt.select"));
      sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: false });
    }
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const windows = sel.windows ?? [];
    /**
     * ⚠⚠ **The LAST window decides which points move** — the owner's ruling of
     * 2026-10-30, and the reference application's rule. Earlier windows only
     * ADD objects to the selection. (For one afternoon every window counted —
     * a same-day ruling the owner reversed; `untouched` below is what keeps the
     * last-window rule from being silent.)
     */
    const last = windows[windows.length - 1];
    if (!last) {
      ctx.echo(t("stretch.refuse.needsCrossing"), "error");
      return;
    }
    if (!last.crossing) {
      // A plain WINDOW captures whole objects, so every vertex is inside and the
      // result is a MOVE. That is correct behaviour, but worth saying out loud so
      // it does not look like the command ignored the distinction.
      ctx.echo(t("stretch.echo.windowIsMove"));
    }
    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined && ctx.drawing.selectable(e));
    if (!entities.length) return;
    /**
     * ⚠⚠ **STRETCH CROSSES PLANES NOW, and it is the only §6 transform whose
     * answer was a RULING rather than arithmetic** (decided 2026-08-31).
     *
     * The other four move a whole entity, so a world delta always decomposes
     * into its frame. STRETCH moves SOME vertices — and a delta with a component
     * along the entity's NORMAL, applied to only part of it, leaves the entity
     * NON-PLANAR, which §16.1 has no way to store. Three cases, and only the
     * third is a problem:
     *
     *     delta lies IN the entity's plane -> stretch, exactly
     *     the whole entity is captured     -> it is a MOVE, which is exact too
     *     partial AND out of plane         -> REFUSE, naming the reason
     *
     * ⚠ Refusing beats the alternatives. Projecting the delta onto the plane
     * would silently do LESS than asked — "a MOVE that shifts a wall by the
     * wrong amount looks like a MOVE that worked", which is the sentence
     * `planeGuard.ts` exists for. Allowing it would store geometry the format
     * cannot represent.
     */

    /**
     * Which of an entity's vertices the window caught (§6.6), and there are two
     * KINDS of window rather than two answers to one question.
     *
     * A plan marquee is a box in the construction plane, and the vertices are
     * already in it. A 3D-pane marquee is a rectangle in PIXELS sweeping a
     * frustum, so a vertex — two numbers in the entity's own plane — has to be
     * PLACED in the world before it can be asked about (§16.1). That placement
     * is the entire difference, and it is why this is per entity.
     */
    const captureOne = (e: Entity, w: SelectionWindow): Capture => {
      const world = w.worldCapture;
      if (world) {
        const frame = planeFrame(normalOf(e));
        const z = e.elevation ?? 0;
        return (p) => world(place(p, frame, z));
      }
      const plan = w.polygon ? polygonCapture(w.polygon) : w.box ? boxCapture(w.box) : null;
      // A window with no shape catches nothing, rather than everything.
      if (!plan) return () => false;
      /**
       * ⚠⚠ **The plan box is in PLAN coordinates, and an entity's vertices are
       * not** — they are two numbers in its own plane. On the world plane those
       * are the same numbers, which is why this read as correct for as long as
       * nothing left it. Off it, the box has to be asked about the vertex's
       * PROJECTION, which is what the 2D pane drew and what the drafter dragged
       * a rectangle around.
       */
      if (isOnWorldPlane(e)) return plan;
      const m = planProjection(planeFrame(normalOf(e)), e.elevation ?? 0);
      return (p) => plan(applyToPoint(m, p));
    };
    /** Caught by the LAST window — see `last` for why only that one. */
    const captureFor = (e: Entity): Capture => captureOne(e, last);

    /** The construction-plane delta as a WORLD vector (§16.1). */
    const worldOf = (d: { x: number; y: number }): Point3 =>
      place(d, ucsPlane(ctx.drawing.ucs.current), 0);

    /** That world vector read in ONE entity's own frame. */
    const inFrame = (e: Entity, world: Point3) => {
      const f = planeFrame(normalOf(e));
      return { dx: dot3(world, f.x), dy: dot3(world, f.y), dz: dot3(world, f.z) };
    };

    /**
     * Is every one of this entity's grips inside the window?
     *
     * ⚠ GRIPS rather than flattened geometry: they are the points STRETCH
     * actually moves, so "all of them caught" is exactly the condition under
     * which the operation is a translation of the whole object.
     */
    const wholeCaptured = (e: Entity, inside: Capture): boolean =>
      gripPoints(e).every((g) => inside(g));

    /**
     * Which two ends of a two-point entity the window caught, or null when it is
     * not one. LINE and a TWO-VERTEX POLYLINE are the entities that stay planar
     * however either end moves.
     */
    const twoEnds = (e: Entity, inside: Capture): [boolean, boolean] | null => {
      const pts =
        e.type === "line"
          ? [e.a, e.b]
          : e.type === "polyline" && e.vertices.length === 2
            ? [e.vertices[0]!, e.vertices[1]!]
            : null;
      return pts ? [inside(pts[0]!), inside(pts[1]!)] : null;
    };

    /**
     * The entities this delta would leave non-planar — §7.5a's third case.
     *
     * ⚠⚠ **This used to refuse EVERY partially-captured entity with an
     * out-of-plane delta, on a reason that is false for two of them.** The
     * sentence said the result would be "off its own plane, which a drawing
     * cannot store"; a drawing stores it perfectly well, and `rotateEntityInWorld`
     * ships one today — a plan line turned 45° about world X has endpoints at
     * world Z 0 and 7.071, held as 2D coordinates plus a normal. A LINE and a
     * TWO-VERTEX POLYLINE are planar BY DEFINITION however either end moves; only
     * three or more vertices can genuinely leave a plane. The rule was true of
     * the union's general member and applied to all of them.
     *
     * ⚠ A POINT needs no exemption and is deliberately not given one: it has a
     * single grip, so it is either wholly captured — a MOVE — or not caught at
     * all, and can never reach here. An unreachable special case is a lie about
     * what the code does.
     *
     * What survives is the case the refusal was actually about, at a fraction of
     * its width: see `stretchTwoPointOutOfPlane` for the one configuration where
     * a two-point entity genuinely has no plane to go to.
     */
    const wouldLeavePlane = (d: { x: number; y: number }): Entity[] => {
      const world = worldOf(d);
      return entities.filter((e) => {
        const { dz } = inFrame(e, world);
        // In the entity's own plane: exact, whatever the window caught.
        if (isZero(dz)) return false;
        // Out of plane but the WHOLE object moves: that is a translation, and
        // `translateEntityInWorld` decomposes it exactly.
        const inside = captureFor(e);
        if (wholeCaptured(e, inside)) return false;
        const ends = twoEnds(e, inside);
        // Three or more vertices: genuinely non-planar, and genuinely refused.
        if (!ends) return true;
        // Two points, so the only refusal left is the degenerate plane.
        return stretchTwoPointOutOfPlane(e, ends, world) === null;
      });
    };

    /**
     * Stretch each entity by the delta READ IN ITS OWN FRAME.
     *
     * ⚠ Per entity, not one delta for all: two entities on different planes see
     * different in-plane components of the same world vector. That is the whole
     * of what crossing planes means here.
     */
    const applyStretch = (d: { x: number; y: number }) => {
      const world = worldOf(d);
      return stretchEntities(entities, (e) => {
        const inside = captureFor(e);
        const { dx, dy, dz } = inFrame(e, world);
        // A whole-captured entity with an out-of-plane component is a MOVE, and
        // is done as one so the elevation is carried rather than dropped.
        if (!isZero(dz) && wholeCaptured(e, inside)) return translateEntityInWorld(e, world);
        // ⚠ A two-point entity dragged out of its plane lands on the plane
        // NEAREST the one it had — the drafter moved a point, so the entity
        // belongs where they put it and the normal changes as little as it can.
        if (!isZero(dz)) {
          const ends = twoEnds(e, inside);
          if (ends && (ends[0] || ends[1])) return stretchTwoPointOutOfPlane(e, ends, world);
        }
        return stretchEntity(e, inside, dx, dy);
      });
    };

    const base = await ctx.getPoint({ prompt: t("prompt.basePoint") });
    if (base.kind !== "point") return;

    const to = await ctx.getPoint({
      prompt: t("prompt.secondPointDisp"),
      basePoint: base.point,
      onPreview: (p, ghost) => {
        const preview = applyStretch(sub(p, base.point)).after;
        ghostEntities(ghost, preview, ctx.drawing);
      },
    });
    if (to.kind !== "point") return;

    const d = sub(to.point, base.point);
    /**
     * ⚠ Checked BEFORE anything is applied, and it refuses the whole gesture
     * rather than the offending entities. A stretch that moved four walls and
     * silently skipped the fifth is worse than one that did nothing and said
     * why — the drafter would have to notice the omission to know it happened.
     */
    const leaving = wouldLeavePlane(d);
    if (leaving.length) {
      ctx.echo(
        tPlural("stretch.refuse.wouldLeavePlane", leaving.length, {
          names: leaving.map((e) => entityTypeName(e.type)).join(", "),
        }),
        "error",
      );
      return;
    }

    const { before, after } = applyStretch(d);
    /**
     * ⚠⚠ **Said, because the last-window rule makes it look like a fault.** An
     * object an EARLIER window caught (or a click picked) is selected, counted
     * as found, and — when none of its points is inside the last window — not
     * stretched. That is the rule working, and with nothing said it reads
     * exactly as the defect fix/101 measured: "2 found", one moved.
     *
     * ⚠ Counted from what did NOT change AND has no point in the window, so an
     * object that moved is never reported, and neither is one the window did
     * reach but that the stretch refused (a span that would collapse).
     */
    const changed = new Set(before.map((e) => e.id));
    const untouched = entities.filter(
      (e) => !changed.has(e.id) && !gripPoints(e).some(captureFor(e)),
    ).length;
    // "The last window" only when there WAS more than one — with a single
    // window the word reads as if the drafter had dragged others.
    if (untouched) {
      ctx.echo(
        tPlural(windows.length > 1 ? "stretch.echo.outsideLastWindow" : "stretch.echo.outsideWindow", untouched),
      );
    }
    if (!before.length) {
      ctx.echo(t("stretch.echo.nothingStretchable"));
      return;
    }
    ctx.modify(before, after, "Stretch");
    ctx.drawing.clearSelection();
    ctx.echo(tPlural("stretch.echo.stretched", before.length));
  },
};

/**
 * ARRAY moved out and became ASSOCIATIVE (spec.md §6.10).
 *
 * What lived here was a copy operation: it cloned the selection into a grid or a
 * ring and forgot it had. §6.10 is explicit that all three array types are "a
 * live parametric entity, not a one-off copy operation", so the replacement in
 * `arrayCommand.ts` consumes its sources and derives its items — and the copy
 * version is gone rather than kept alongside, because two commands with the same
 * name and different memories is the worst of both.
 */
