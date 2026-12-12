import { describe, expect, it } from "vitest";
import { buildArcLength, dimArcCommand } from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeArc, makeCircle, type DimensionEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { t } from "../../i18n/t";

/**
 * §8.14's DIMARC — how far it is ALONG a curved wall, not across it.
 *
 * ⚠⚠ **The thing worth testing here is that PLACEMENT cannot change the
 * MEASUREMENT.** `measureArcLength` shares `sweepContaining` with
 * `measureAngular`, which reads `linePoint` to decide which of the two sweeps
 * between the origins is meant. That is right for DIMANGULAR — the drafter picks
 * two legs and genuinely chooses which angle — and wrong here, where the sweep
 * belongs to an arc that is already drawn. So the pick is projected onto the ray
 * through the arc's midpoint, and the far-side test below is what says so.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (msg) => echoes.push(msg),
  });
  return { drawing, session, echoes };
}

const dims = (d: Drawing): DimensionEntity[] =>
  [...d.all()].filter((e): e is DimensionEntity => e.type === "dimension");

async function dimension(session: CommandSession, place: string) {
  const running = session.run(dimArcCommand);
  await settle();
  session.submitText(place);
  await settle();
  session.cancel();
  await settle();
  await running;
}

describe("§8.14 DIMARC, driven", () => {
  it("measures the LENGTH along a quarter arc, not the chord across it", async () => {
    const { drawing, session } = harness();
    const arc = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(arc);
    drawing.setSelection([arc.id]);
    await dimension(session, "20,20");

    const [dim] = dims(drawing);
    expect(dim, "no dimension was committed").toBeDefined();
    expect(dim.dimType).toBe("arclength");
    // r·θ = 10 · π/2. The CHORD would be 14.142, and a linear dimension over the
    // same two points is exactly the mistake this command exists to avoid.
    expect(dim.measurement).toBeCloseTo((10 * Math.PI) / 2, 9);
    expect(dim.measurement).not.toBeCloseTo(Math.hypot(10, 10), 3);
  });

  it("⚠⚠ placing it on the FAR side does not switch it to the major arc", async () => {
    const { drawing, session } = harness();
    const arc = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(arc);
    drawing.setSelection([arc.id]);
    // Diametrically opposite the arc. Without the projection onto the mid-angle
    // ray, `sweepContaining` reads this as the COMPLEMENTARY sweep — 3π/2, a
    // length of 47.12 for an arc the drafter can see is a quarter of a circle.
    await dimension(session, "-50,-50");

    const [dim] = dims(drawing);
    expect(dim).toBeDefined();
    expect(dim.measurement).toBeCloseTo((10 * Math.PI) / 2, 9);
    expect(dim.measurement).not.toBeCloseTo((10 * 3 * Math.PI) / 2, 3);
    // The placement kept its DISTANCE from the centre and took its direction
    // from the geometry — it is out at 70.71, on the arc's own side.
    expect(Math.hypot(dim.linePoint.x, dim.linePoint.y)).toBeCloseTo(Math.hypot(50, 50), 9);
    expect(dim.linePoint.x).toBeGreaterThan(0);
    expect(dim.linePoint.y).toBeGreaterThan(0);
  });

  it("measures a MAJOR arc as the major arc", async () => {
    // The mid-angle ray lies inside a sweep over 180° just as it does inside a
    // minor one, so the projection holds here too rather than quietly inverting.
    const { drawing, session } = harness();
    const arc = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: (3 * Math.PI) / 2 },
      drawing.activeLayer,
    );
    drawing.add(arc);
    drawing.setSelection([arc.id]);
    await dimension(session, "0,20");

    const [dim] = dims(drawing);
    expect(dim.measurement).toBeCloseTo((10 * 3 * Math.PI) / 2, 9);
  });

  it("associates, and the length FOLLOWS the arc when it is resized", async () => {
    const { drawing, session } = harness();
    const arc = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(arc);
    drawing.setSelection([arc.id]);
    await dimension(session, "20,20");

    const before = dims(drawing)[0];
    expect(before.refVertex, "no association to the centre").toBeDefined();
    expect(before.ref1).toBeDefined();
    expect(before.ref2).toBeDefined();

    drawing.replace({ ...arc, radius: 20 });
    const after = dims(drawing)[0];
    expect(after.measurement, "the length did not follow the arc").toBeCloseTo(
      (20 * Math.PI) / 2,
      9,
    );
  });

  it("⚠ the centre association is the arc's centre grip, not grip 0", async () => {
    const { drawing, session } = harness();
    const arc = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(arc);
    drawing.setSelection([arc.id]);
    await dimension(session, "20,20");

    const dim = dims(drawing)[0];
    expect(dim.vertex!.x).toBeCloseTo(0, 9);
    expect(dim.vertex!.y).toBeCloseTo(0, 9);
    // Grip 0 is (10, 0). A dimension whose vertex sat there would measure from
    // the arc's start point and report a length belonging to no arc at all.
    expect(Math.hypot(dim.vertex!.x, dim.vertex!.y)).toBeCloseTo(0, 9);
  });

  it("⚠ REFUSES a circle, which has no two ends to measure between", async () => {
    const { drawing, session, echoes } = harness();
    const c = makeCircle(drawing.nextId(), pt(0, 0), 10, drawing.activeLayer);
    drawing.add(c);
    drawing.setSelection([c.id]);
    await dimension(session, "20,20");

    expect(dims(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toContain(t("dim.refuse.arcLengthNeedsArc"));
    // ⚠ And NOT §8.7's, which names a radius and a diameter — neither of which
    // the drafter asked for, and a circle is a legal target for both.
    expect(echoes.join(" ")).not.toContain(t("dim.refuse.needArcOrCircle"));
  });
});

/**
 * ⚠⚠ **The PREVIEW's number, which the drafter reads while dragging and which
 * nothing else measures.** A mutant setting `measurement` to a constant 0 killed
 * none of the six tests above: the Drawing recomputes it on add, and recomputes
 * the origins from the refs too. Every one of those tests reads the entity AFTER
 * the Drawing has corrected it, so they cannot see what the builder decided —
 * and the ghost label is `fmtLen(preview.measurement)`, built by this function
 * and shown before any Drawing is involved.
 */
describe("§8.14 what the ghost shows before it is committed", () => {
  const ctxFor = (drawing: Drawing) =>
    ({ drawing, nextId: () => "p", commit: () => {}, echo: () => {} }) as unknown as Parameters<
      typeof buildArcLength
    >[1];

  it("the builder's OWN measurement is the arc length, before any recompute", () => {
    const drawing = new Drawing("d", "D");
    const arc = makeArc(
      "a1",
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    const preview = buildArcLength("p", ctxFor(drawing), arc, "Standard", pt(20, 20));
    expect(preview.measurement).toBeCloseTo((10 * Math.PI) / 2, 9);
  });

  it("and the ghost cannot be dragged onto the major arc either", () => {
    const drawing = new Drawing("d", "D");
    const arc = makeArc(
      "a1",
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    const preview = buildArcLength("p", ctxFor(drawing), arc, "Standard", pt(-50, -50));
    expect(preview.measurement).toBeCloseTo((10 * Math.PI) / 2, 9);
    expect(preview.linePoint.x).toBeGreaterThan(0);
  });

  it("the ORIGINS it hands the ghost are the arc's two ends, in order", () => {
    // The committed entity has these overwritten from `ref1`/`ref2` on add, so a
    // builder that swapped them would look correct everywhere except the ghost.
    const drawing = new Drawing("d", "D");
    const arc = makeArc(
      "a1",
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    const preview = buildArcLength("p", ctxFor(drawing), arc, "Standard", pt(20, 20));
    expect(preview.origin1.x).toBeCloseTo(10, 9);
    expect(preview.origin1.y).toBeCloseTo(0, 9);
    expect(preview.origin2.x).toBeCloseTo(0, 9);
    expect(preview.origin2.y).toBeCloseTo(10, 9);
  });
});
