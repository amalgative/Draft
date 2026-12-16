import { entityTypeName } from "../../i18n/entityTypeName";
import { normalOf, type Entity, type PolyVertex, type RegionEntity, type SolidEntity } from "../../engine/scene/entity";
import { regionNetArea, regionPerimeter } from "../../engine/scene/regionArea";
import { massPropertiesOf, regionMassPropertiesOf } from "../../engine/scene/massProperties";
import { loopOf } from "../../engine/hatch/boundary";
import { loopArea2 } from "../../engine/scene/profile";
import { loopIsFinite, selfIntersections } from "../../engine/scene/regionSelfIntersect";
import { editableFields } from "../../engine/scene/properties";
import { t, tPlural } from "../../i18n/t";
import { toUcs } from "../../engine/scene/ucs";
import type { Point } from "../../engine/geometry/vec";
import { fmtAng, fmtLen, fmtPoint3 } from "../format";
import { isWorldNormal } from "../../engine/geometry/plane";
import type { CommandContext, CommandDef } from "../types";

/**
 * §6.12's three inquiry commands — DIST, AREA and LIST.
 *
 * **The first three of §15's twelve refusals to come off that list.** Each was a
 * name in §15's alias table with no behaviour anywhere in `spec.md`, so building
 * one meant writing the spec first; §6.12 is that spec, and it was written
 * before any of this.
 *
 * **None of the three changes the drawing**, so none makes an undo step or
 * disturbs the selection. They report and stop. They are still in `groups.ts`
 * — a generated menu is a list of things a drafter can go and do, and these are
 * three of them — but LAST in Modify, after everything that is an edit.
 */

/**
 * §16.2's elevation rule, in one place.
 *
 * **An ABSENT `z` means the CURRENT ELEVATION, never zero** — `PointResult.z`
 * says so in as many words, and a reader that defaulted to 0 would put every
 * measurement on a raised drawing back on the ground.
 *
 * ONE reader, because the two that wanted it — DIST and ID — both reached for it
 * through a cast on `Point`, and `Point` has never had a third ordinate. The
 * cast is what let a dead read compile.
 */
const elevationOf = (ctx: CommandContext, z: number | undefined): number =>
  z ?? ctx.drawing.currentElevation;

/** A length in the drawing's units, an angle in its angle format (§8.1). */
const say = (ctx: CommandContext, text: string) => ctx.echo(text);

/**
 * DIST — the distance, angle and per-axis deltas between two points.
 */
export const distCommand: CommandDef = {
  id: "inquiry.dist",
  title: "Distance",
  aliases: ["dist", "di", "distance"],

  async run(ctx) {
    const a = await ctx.getPoint({ prompt: t("inquiry.prompt.firstPoint") });
    if (a.kind !== "point") return;
    const b = await ctx.getPoint({ prompt: t("inquiry.prompt.secondPoint"), basePoint: a.point });
    if (b.kind !== "point") return;

    // ⚠ The Z travels on the RESULT, beside the point, never on it — which is
    // what the old code got wrong by reading it off a `Point`.
    say(ctx, describeDistance(ctx, a.point, b.point, a.z, b.z));
  },
};

/**
 * What DIST reports.
 *
 * ⚠ **Measured in the CURRENT UCS** (§6.12, §16.3). Every other reading on
 * screen is — the coordinate readout, Ortho's axes, a typed `@10<45` — and a
 * rotated frame that reported world angles would be lying in the one command
 * whose entire output is a reading.
 */
export function describeDistance(
  ctx: CommandContext,
  a: Point,
  b: Point,
  za?: number,
  zb?: number,
): string {
  const ucs = ctx.drawing.ucs.current;
  const pa = toUcs(ucs, a);
  const pb = toUcs(ucs, b);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  // ⚠⚠ **Z COMES FROM THE WORLD POINTS, NOT FROM `toUcs`.** `toUcs` returns a
  // point in the construction PLANE and has only ever returned two ordinates —
  // so `(toUcs(...) as { z?: number }).z` was `undefined` every time, `dz` was
  // always 0, and DIST reported `Distance 0` between two points ten units apart
  // in Z while its own comment promised the length of the line a drafter would
  // draw. **The `as` cast is what hid it**: it told the compiler to expect a
  // field the type does not have, so nothing could say the read was dead.
  // Found 2026-08-30 while building ID, which had copied the same shape.
  // ⚠ The construction plane is parallel to the world XY plane for every frame
  // §16.3 can currently hold, so world Δz IS the out-of-plane delta. A tilted
  // UCS would need `toUcs` to carry three ordinates, which it does not; that is
  // a limit of the frame rather than of this line.
  const dz = elevationOf(ctx, zb) - elevationOf(ctx, za);
  // The 3D distance, so a measurement between points at different elevations is
  // the length of the line a drafter would draw between them.
  const distance = Math.hypot(dx, dy, dz);
  const angle = Math.atan2(dy, dx);

  // ⚠⚠ **KEYED as of 2026-08-30, and it had been invisible to the census** —
  // not because of where it sat, but because `isSentence` needs three tokens and
  // three runs of three letters, and `Distance ${…}` has two of each. **A
  // sentence ASSEMBLED from short fragments is judged one fragment at a time**,
  // so DIST's entire output — the whole of what this command says — was English
  // in French and no instrument could see it.
  // ⚠ ΔZ only when there IS one, so a flat drawing — which is every drawing so
  // far — gets two deltas rather than a permanent "ΔZ 0'-0"" that means nothing.
  const values = {
    distance: fmtLen(distance),
    angle: fmtAng(angle < 0 ? angle + Math.PI * 2 : angle),
    dx: fmtLen(dx),
    dy: fmtLen(dy),
  };
  return dz === 0
    ? t("inquiry.echo.dist", values)
    : t("inquiry.echo.distZ", { ...values, dz: fmtLen(dz) });
}

/**
 * AREA — the area and perimeter of a region.
 *
 * Points or an Object, per §6.12. The conventional Add and Subtract modes are a
 * deliberate gap, recorded there: they are a running total across regions, which
 * is a different command shape, and two AREA calls with a subtraction answer the
 * same question.
 */
export const areaCommand: CommandDef = {
  id: "inquiry.area",
  title: "Area",
  aliases: ["area", "aa"],

  async run(ctx) {
    const first = await ctx.getPoint({
      prompt: t("inquiry.prompt.firstCorner"),
      keywords: ["Object"],
    });
    if (first.kind === "cancelled") return;

    if (first.kind === "keyword") {
      const pick = await ctx.getPoint({ prompt: t("inquiry.prompt.selectToMeasure") });
      if (pick.kind !== "point") return;
      const hit = ctx.drawing.pick(pick.point, 0.5);
      if (!hit) {
        ctx.echo(t("inquiry.refuse.nothingThere"), "error");
        return;
      }
      /**
       * §5.14's REGION answers for itself, before `closedLoop` is asked.
       *
       * ⚠⚠ **AREA REFUSED A REGION WITH A HOLE, and told the drafter it was not
       * CLOSED.** `closedLoop` goes through `loopOf`, which returns null unless
       * `flatten` yields exactly ONE path — and a region flattens to one chain
       * per loop, which is the whole shape of the entity. So a region was
       * measured right up until it had the one feature §5.14 exists for, and the
       * refusal then asserted something false about the drawing: a region is the
       * closed-AREA entity, and sending a drafter to close it sends them to fix
       * something that is not broken. Measured: a 20x20 with an 8x8 hole was
       * refused, the same square without the hole reported 400.
       *
       * ⚠ **NET area, and a perimeter that INCLUDES the holes.** The two are
       * opposite on purpose — a hole removes material and adds edge — and both
       * are exact here rather than tessellated, which the polyline path below
       * cannot be: `loopOf` samples at a tolerance, and that is what reported
       * **302.39 for a circle whose area is 314.16**.
       */
      if (hit.type === "region") {
        const said = describeRegionArea(hit.loops);
        if ("refusal" in said) ctx.echo(said.refusal, "error");
        else say(ctx, said.text);
        return;
      }
      const loop = closedLoop(hit);
      if (!loop) {
        // Named, and the reason is the useful half: an open figure has no area,
        // and closing it silently would invent an edge the drafter did not draw.
        // ⚠ The entity noun was the SUBJECT — `That ${hit.type} is not closed`
        // (rule 1). `entityTypeName` already resolves those nouns; the sentence
        // owns its own subject now and the noun follows as the object.
        ctx.echo(
          t("inquiry.refuse.notClosed", { what: entityTypeName(hit.type) }),
          "error",
        );
        return;
      }
      const said = describeArea(loop);
      if ("refusal" in said) {
        ctx.echo(said.refusal, "error");
        return;
      }
      say(ctx, said.text);
      return;
    }

    // Picked corners. The loop CLOSES back to the first point, which is what
    // makes three picks a triangle rather than an open chain with no area.
    const points: Point[] = [first.point];
    for (;;) {
      const next = await ctx.getPoint({
        prompt: t("inquiry.prompt.nextCorner", { count: points.length }),
        basePoint: points[points.length - 1],
      });
      if (next.kind !== "point") break;
      points.push(next.point);
    }
    if (points.length < 3) {
      ctx.echo(t("inquiry.refuse.threeCorners"), "error");
      return;
    }
    const said = describeArea(points);
    if ("refusal" in said) {
      ctx.echo(said.refusal, "error");
      return;
    }
    say(ctx, said.text);
  },
};

/**
 * A closed loop for this entity, or null when it is not closed.
 *
 * ⚠ **Tessellated at a MEASUREMENT tolerance, not a display one**, and a test
 * written from §6.12 caught the difference. `loopOf`'s default is 0.05 — right
 * for a hatch, whose facets must match the outline it is drawn with — and on a
 * radius-10 circle that is a sixteen-sided polygon: AREA reported **302.39 for a
 * shape whose area is 314.16**, 3.7% low, and a perimeter to match. A drafter
 * measuring a circular room would have been told the wrong number by a command
 * whose entire purpose is the number.
 *
 * The tolerance is RELATIVE to the shape, because an absolute one is either
 * useless on a large drawing or absurd on a small one: a millionth of the
 * figure's own extent puts the area error below a part in a hundred thousand
 * whatever the units are.
 */
const MEASURE_RELATIVE_TOLERANCE = 1e-6;

export function closedLoop(e: Entity): readonly Point[] | null {
  if (e.type === "hatch") {
    // The OUTER boundary. A hatch's islands are holes in its fill, and §6.12
    // asks for the area of a region rather than of a fill — reporting the
    // net figure would need the island rule and would answer a question AREA
    // was not asked. Stated rather than silently outer-only: see the note.
    const loops = e.loops;
    return loops.length ? loops[0] : null;
  }
  // Two passes: a cheap one to learn how big the figure is, then a fine one at a
  // tolerance scaled to it.
  const coarse = loopOf(e);
  if (!coarse || coarse.length < 3) return null;
  let size = 0;
  for (const p of coarse) size = Math.max(size, Math.abs(p.x), Math.abs(p.y));
  for (let i = 1; i < coarse.length; i++) {
    size = Math.max(size, Math.hypot(coarse[i].x - coarse[0].x, coarse[i].y - coarse[0].y));
  }
  const fine = loopOf(e, Math.max(size, 1) * MEASURE_RELATIVE_TOLERANCE);
  return fine && fine.length > 2 ? fine : coarse;
}

/**
 * What AREA has to say — a sentence, or a reason there is no number.
 *
 * ⚠ Two members rather than a nullable string, so a caller cannot echo a refusal
 * as though it were a measurement, and cannot forget the case exists.
 */
export type AreaResult = { readonly text: string } | { readonly refusal: string };

/**
 * The sentence AREA reports.
 *
 * ⚠ **It CLOSES the loop itself**, and the first version did not — it assumed
 * every caller had appended the first point. Two of the three had; `closedLoop`
 * had not, because `loopOf` deliberately drops the duplicated closing point.
 * The shoelace sum was therefore missing one edge, and a radius-10 circle came
 * back as 313.9585 instead of 314.1593: the omitted term is exactly twice the
 * triangle the closing chord makes with the origin. Small, plausible, and wrong
 * — which is the worst kind of number for a command whose whole output is one.
 *
 * Closing here rather than at each call site is what makes it impossible to get
 * wrong again: there is one rule and one place that knows it.
 */
export function describeArea(open: readonly Point[]): AreaResult {
  const first = open[0];
  const last = open[open.length - 1];
  const alreadyClosed = open.length > 2 && first.x === last.x && first.y === last.y;
  const closed = alreadyClosed ? open : [...open, first];

  /**
   * ⚠⚠ **A boundary that crosses itself has no area, and the shoelace does not
   * say so — it returns a number.** For a bowtie the two lobes carry opposite
   * signs and cancel: AREA reported **0.0000** for a figure plainly enclosing
   * something, and `Math.abs` could not tell that apart from a real zero. Not a
   * refusal, a successful answer carrying nothing — the same shape that had
   * already been found in eight area accumulators and in the region booleans.
   *
   * ⚠ It goes HERE rather than at the two call sites, for the reason the closing
   * rule above goes here: the Object path and the picked-corners path both reach
   * this function, and a drafter can pick a bowtie by hand just as easily as
   * they can select one. One rule, one place that knows it.
   *
   * ⚠ The loop is passed UNCLOSED. `selfIntersections` wraps the last vertex to
   * the first itself, so handing it the closed copy would add a zero-length edge.
   */
  const ring = alreadyClosed ? open.slice(0, -1) : open;

  /**
   * ⚠⚠ **Checked BEFORE the crossing test, because that test degrades silently
   * on a non-finite coordinate rather than failing.** Every comparison against a
   * NaN is false, so a triangle with one NaN x came back as "crosses itself at 3
   * places" — the right decision to refuse, with a reason that would send a
   * drafter to redraw a boundary that is fine.
   *
   * ⚠ It is here despite the importers guarding with `isFinite`, and that is the
   * point: **a reachability argument is a claim about code somewhere else, and
   * nothing tests that the door's guard still stands.** Removing it would fail no
   * test in this repository. The kernel session put the same objection better —
   * a guard at the door is one refactor away from not being there.
   */
  if (!loopIsFinite(ring)) return { refusal: t("inquiry.refuse.notFinite") };

  const crossings = selfIntersections(ring);
  if (crossings.length > 0) {
    return {
      refusal: tPlural("inquiry.refuse.selfIntersecting", crossings.length, {
        count: crossings.length,
      }),
    };
  }

  const area = Math.abs(loopArea2(closed)) / 2;
  let perimeter = 0;
  for (let i = 0; i + 1 < closed.length; i++) {
    perimeter += Math.hypot(closed[i + 1].x - closed[i].x, closed[i + 1].y - closed[i].y);
  }
  // ⚠ The AREA is NOT run through `fmtLen`. §8.1's formatter is a LENGTH
  // formatter: in an architectural drawing it would report a square footage as
  // `3'-4"`, which is a number that means nothing. Square units are their own
  // quantity and are reported as one.
  /**
   * ⚠⚠ **The ANSWER is checked, not only the input.** `loopIsFinite` above
   * asks whether the coordinates are real numbers; the shoelace then
   * MULTIPLIES them, and a product of two finite coordinates can overflow.
   * Measured: a square of side 1e160 — every coordinate finite, every
   * comparison sound — reported **"Area Infinity sq units"**.
   *
   * ⚠ That is a different class from a non-finite input and no input check
   * can reach it. The geometry-kernel session named the general form while
   * validating a measure of its own: **a control run somewhere the
   * instrument will never operate validates nothing.** An input guard runs
   * before the arithmetic; overflow happens inside it.
   */
  if (!Number.isFinite(area) || !Number.isFinite(perimeter)) {
    return { refusal: t("inquiry.refuse.tooLargeToMeasure") };
  }
  return { text: t("inquiry.echo.area", { area: round(area), perimeter: fmtLen(perimeter) }) };
}

/**
 * The sentence AREA reports for a §5.14 REGION.
 *
 * ⚠⚠ **Every guard `describeArea` applies, applied PER LOOP.** Reusing that
 * function was not possible — it takes one ring of points and a region is a list
 * of loops with bulges — so the risk is the one this repository keeps recording:
 * a second implementation that silently decided fewer things than the first.
 * The three it must not drop are non-finite coordinates, a boundary that crosses
 * itself, and an answer that overflowed even though every input was finite.
 *
 * ⚠ **A hole is checked exactly as the outer loop is.** `REGION` has refused a
 * self-crossing boundary at creation since 2026-09-04, but a region saved before
 * that guard, or written by another program, reaches this unchecked — the same
 * argument `regionBoolean.refuse.operandCrosses` is kept for, and that one is
 * not treated as dead defence.
 */
export function describeRegionArea(loops: readonly (readonly PolyVertex[])[]): AreaResult {
  if (!loops.length) return { refusal: t("inquiry.refuse.notFinite") };
  for (const loop of loops) {
    if (!loopIsFinite(loop)) return { refusal: t("inquiry.refuse.notFinite") };
    const crossings = selfIntersections(loop);
    if (crossings.length > 0) {
      return {
        refusal: tPlural("inquiry.refuse.selfIntersecting", crossings.length, {
          count: crossings.length,
        }),
      };
    }
  }

  const area = regionNetArea(loops);
  const perimeter = regionPerimeter(loops);
  /**
   * ⚠⚠ **The ANSWER is checked, not only the input** — `describeArea`'s own
   * finding, and it applies here for the same reason. `loopIsFinite` asks whether
   * the coordinates are real numbers; the area then MULTIPLIES them, and a
   * product of two finite coordinates can overflow. A square of side 1e160 has
   * every coordinate finite and reported "Area Infinity sq units".
   */
  if (!Number.isFinite(area) || !Number.isFinite(perimeter)) {
    return { refusal: t("inquiry.refuse.tooLargeToMeasure") };
  }
  // ⚠ The AREA is not run through `fmtLen`, for the reason `describeArea`
  // records: §8.1's formatter is a LENGTH formatter and would report a square
  // footage as `3'-4"`. Square units are their own quantity.
  return { text: t("inquiry.echo.area", { area: round(area), perimeter: fmtLen(perimeter) }) };
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * LIST — what the drawing stores about the selected objects.
 *
 * ⚠ **It reads `editableFields`, the same table the Properties palette reads**
 * (§14 gap 8), so the two cannot disagree about what a circle has. What LIST
 * adds is that it answers for a SELECTION; the palette shows geometry one object
 * at a time.
 */
const LIST_CAP = 20;

export const listCommand: CommandDef = {
  id: "inquiry.list",
  title: "List",
  aliases: ["list", "li"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("inquiry.prompt.selectToList"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);

    for (const e of entities.slice(0, LIST_CAP)) {
      for (const line of describeEntity(ctx, e)) ctx.echo(line);
    }
    if (entities.length > LIST_CAP) {
      // ⚠ NOT a silent cap. A command line is not a report window, and LIST on a
      // thousand objects would push the drawing's whole history out of the
      // scrollback — but a drafter who is not told will read the last twenty as
      // the whole answer.
      ctx.echo(tPlural("inquiry.echo.moreNotListed", entities.length - LIST_CAP));
    }
  },
};

/** The lines LIST prints for one entity. */
export function describeEntity(ctx: CommandContext, e: Entity): string[] {
  const layer = ctx.drawing.layer(e.layerId);
  const lines = [
    t("inquiry.list.header", {
      type: e.type.toUpperCase(),
      layer: layer?.name ?? e.layerId,
      color: e.color,
      linetype: e.linetype,
      lineweight: e.lineweight === -1 ? "ByLayer" : e.lineweight,
    }),
  ];
  const fields = editableFields(e);
  if (fields.length) {
    lines.push(
      "    " +
        fields
          .map((f) =>
            // ⚠ `t(f.labelKey)`, because LIST is READ. It is the third reader of
            // this table — the handoff named two — and it is the one that echoes
            // the label with no sentence around it.
            f.kind === "number"
              ? `${t(f.labelKey)} ${round(f.get(e))}`
              : f.kind === "choice"
                ? `${t(f.labelKey)} ${f.get(e)}`
                : t(f.get(e) ? "inquiry.list.flagOn" : "inquiry.list.flagOff", {
                    label: t(f.labelKey),
                  }),
          )
          .join("  "),
    );
  }
  /**
   * §16.1's PLANE, in words — the half that cannot be a properties row.
   *
   * ⚠⚠ **Added 2026-09-01, because §16.3's Dynamic UCS made off-plane geometry
   * easy to create by hovering a face, and NOTHING in the application said so.**
   * A circle drawn on a wall listed as an ordinary circle with a centre and a
   * radius, and a drafter had no way to discover which plane those coordinates
   * were measured in.
   *
   * ⚠ Said only when there IS something to say. Absent means the world plane,
   * which is every entity of every 2D drawing, and a line repeating that on
   * every LIST would train people to skim the output.
   *
   * ⚠ A NORMAL rather than a properties row on purpose: it is a unit direction,
   * and `properties.ts` refuses that shape for `xline`'s own direction — "a
   * palette row of components a drafter has to keep normalised by hand is not
   * an editable field". Reading it is the need; `UCS Object` is how a drafter
   * ADOPTS it, and `UCS` is how they draw on it.
   *
   * ⚠ Through `normalOf`, not the field: a solid can carry a stray normal
   * (fix/066-tilted-ucs-solids), and LIST naming a plane for a body that has
   * none would be the one place the stray field still showed.
   */
  const n = normalOf(e);
  if (!isWorldNormal(n)) {
    lines.push(`    ${t("inquiry.list.plane", { normal: fmtPoint3(n) })}`);
  }
  return lines;
}

/**
 * ID — where is that point.
 *
 * The smallest command in the product, and it earns its place by being the only
 * way to ask *where is that* without drawing something to measure from: DIST
 * needs two points, and a drafter who wants one is not helped by being asked for
 * a second.
 *
 * ⚠⚠ **It does NOT move the last point `@` is relative to**, and the conventional
 * one does. §1.1 reads relative input from the last point a command COMMITTED,
 * and letting a query move it would mean a command that changes nothing changes what the
 * next typed coordinate means. Recorded in §6.12 as a deliberate divergence
 * rather than left as a difference somebody later "fixes".
 */
export const idCommand: CommandDef = {
  id: "inquiry.id",
  title: "ID Point",
  aliases: ["id"],

  async run(ctx) {
    const p = await ctx.getPoint({ prompt: t("inquiry.prompt.idPoint") });
    if (p.kind !== "point") return;
    say(ctx, describePoint(ctx, p.point, p.z));
  },
};

/**
 * What ID reports.
 *
 * **In the CURRENT UCS** (§6.12, §16.3), and with more force than DIST needs it:
 * a coordinate is the reading most likely to be typed straight back in, and a
 * number that cannot be typed back into the frame it was read from is worse than
 * no number at all.
 */
export function describePoint(ctx: CommandContext, world: Point, pz?: number): string {
  const u = toUcs(ctx.drawing.ucs.current, world);
  // ⚠ From the WORLD point — `toUcs` drops the third ordinate, and reading it
  // back off the result is the dead read that made DIST report a distance of
  // zero between two elevations. See `describeDistance`.
  const z = elevationOf(ctx, pz);
  // ⚠ Z only when there IS one — DIST's ΔZ rule, held to so the two readings
  // agree about what a flat drawing looks like.
  return z === 0
    ? t("inquiry.echo.id", { x: fmtLen(u.x), y: fmtLen(u.y) })
    : t("inquiry.echo.idZ", { x: fmtLen(u.x), y: fmtLen(u.y), z: fmtLen(z) });
}

/**
 * MASSPROP — what a §16.9 solid physically is.
 *
 * ⚠⚠ **Volume, never mass.** Other CAD programs print a mass equal to the volume
 * because they assume unit density. Draft has no density anywhere — not on a
 * solid, not on a layer, not in the units engine — so printing a mass would put
 * the volume under a name that invites a drafter to believe a material has been
 * accounted for. §8.1 already refuses to invent a unit for a bare arithmetic
 * result; this is that rule applied to a body.
 *
 * ⚠ **Non-solids are counted and skipped, not refused.** A drafter who window-
 * selects a room has caught the walls, the dimensions and the text as well, and
 * refusing the query because of them would make the command unusable exactly
 * where it is wanted. What was skipped is REPORTED, so a selection that measured
 * nothing says so rather than returning a silent zero.
 */
export const massPropCommand: CommandDef = {
  id: "inquiry.massprop",
  title: "Mass Properties",
  aliases: ["massprop"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("inquiry.prompt.selectToMass"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    const solids = entities.filter((e): e is SolidEntity => e.type === "solid");
    const regions = entities.filter((e): e is RegionEntity => e.type === "region");

    const m = massPropertiesOf(solids);
    const rm = regionMassPropertiesOf(regions);
    if (!m && !rm) {
      // Named, and the reason names the way OUT — a refusal that does not say
      // how to make one of the things this measures is a refusal a drafter
      // cannot act on. ⚠ It names REGION rather than the boolean commands: the
      // booleans COMBINE two areas that already exist, so telling a drafter who
      // has just used one to use one is the error the old sentence made.
      ctx.echo(t("inquiry.refuse.nothingMeasurable"), "error");
      return;
    }

    // Separate echoes rather than one assembled sentence: gluing translated
    // fragments together is how punctuation and agreement end up belonging to
    // the code instead of to the language.
    /**
     * ⚠⚠ **TWO BLOCKS for a mixed selection, not one type skipped** (the PM's
     * ruling). A drafter who selects both wants both, and the skipped count
     * exists for things Draft cannot measure rather than for things it measures
     * DIFFERENTLY. A body has a volume and an area has none; reporting them
     * together under one heading would be the invented unit §8.1 refuses.
     */
    if (m) {
      say(ctx, tPlural("inquiry.echo.massCount", m.count));
      say(
        ctx,
        t("inquiry.echo.massVolume", {
          volume: round(m.volume),
          area: round(m.surfaceArea),
        }),
      );
      say(ctx, t("inquiry.echo.massCentroid", { point: fmtPoint3(m.centroid) }));
      say(ctx, t("inquiry.echo.massBounds", { min: fmtPoint3(m.min), max: fmtPoint3(m.max) }));
    }

    if (rm) {
      say(ctx, tPlural("inquiry.echo.massRegionCount", rm.count));
      // ⚠ Area is NOT run through `fmtLen`, on §6.12's existing rule: a length
      // formatter would report a square footage as `3'-4"`. The perimeter IS a
      // length and is formatted as one.
      say(ctx, t("inquiry.echo.massRegionArea", { area: round(rm.area) }));
      say(ctx, t("inquiry.echo.massRegionPerimeter", { perimeter: fmtLen(rm.perimeter) }));
      // ⚠ A 2D centroid printed through `fmtPoint3` would say `Z 0` about a flat
      // area, which is a small lie about what was measured — hence its own key.
      if (rm.centroid) {
        say(
          ctx,
          t("inquiry.echo.massRegionCentroid", {
            x: fmtLen(rm.centroid.x),
            y: fmtLen(rm.centroid.y),
          }),
        );
      }
    }

    // ⚠ Everything that was neither, counted once across both blocks.
    const skipped = entities.length - solids.length - regions.length;
    if (skipped) say(ctx, tPlural("inquiry.echo.massSkipped", skipped));
  },
};
