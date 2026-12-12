import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { arcCommand, circleCommand } from "./circle";
import { lineCommand } from "./line";
import { rectangleCommand } from "./polyline";
import type { CircleEntity } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import { rotatedAboutX, rotatedAboutY, rotatedAboutZ, withOrigin, WORLD_UCS, type Ucs } from "../../engine/scene/ucs";
import { fmtLen } from "../format";
import { t } from "../../i18n/t";

/**
 * CIRCLE's **Ttr** — tangent, tangent, radius (spec.md §5.3; owner,
 * 2026-10-19: "Add Ttr to CIRCLE").
 *
 * It is §16.10's CYLINDER and CONE base-circle Ttr (`circleByTtr`), which is
 * FILLET's tangent-circle solver (`filletBetween`) without the trimming — so
 * these ask CIRCLE what `primitiveEntryModes.test.ts` asks the primitives, and
 * the answers are numbers written by hand.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

type H = ReturnType<typeof harness>;
function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (s) => echoes.push(s),
  });
  return { drawing, session, echoes };
}

/** Run `cmd` with these answers; whatever it is still asking afterwards is cancelled. */
async function drive(h: H, cmd: CommandDef, lines: readonly string[]) {
  const running = h.session.run(cmd);
  for (const l of lines) {
    await settle();
    h.session.submitText(l);
  }
  await settle();
  await settle();
  h.session.cancel();
  await settle();
  await running;
}

const circles = (d: Drawing): CircleEntity[] =>
  [...d.modelSpace().all()].filter((e): e is CircleEntity => e.type === "circle");
/** The circles CIRCLE Ttr made — every circle after the first `skip`, which the fixture drew. */
const made = (d: Drawing, skip = 0): CircleEntity[] => circles(d).slice(skip);
const near = (p: Point, q: Point) => {
  expect(p.x).toBeCloseTo(q.x, 9);
  expect(p.y).toBeCloseTo(q.y, 9);
};

/** Two lines meeting square at the origin, along +X and +Y. */
const CORNER = async (h: H) => {
  await drive(h, lineCommand, ["0,0", "20,0", ""]);
  await drive(h, lineCommand, ["0,0", "0,20", ""]);
};

describe("CIRCLE Ttr (§5.3)", () => {
  it("offers Ttr at the centre prompt, beside 2Point and 3Point", async () => {
    const h = harness();
    const running = h.session.run(circleCommand);
    await settle();
    expect(h.session.keywords).toEqual(["2Point", "3Point", "Ttr"]);
    h.session.submitText("Ttr");
    await settle();
    expect(h.session.prompt).toContain(t("circle.prompt.tangent1"));
    h.session.cancel();
    await running;
  });

  it("asks for the tangents and then CIRCLE's own radius prompt", async () => {
    const h = harness();
    await CORNER(h);
    const running = h.session.run(circleCommand);
    const seen: string[] = [];
    for (const l of ["Ttr", "5,0", "0,5"]) {
      await settle();
      seen.push(h.session.prompt);
      h.session.submitText(l);
    }
    await settle();
    seen.push(h.session.prompt);
    h.session.cancel();
    await running;
    expect(seen[1]).toContain(t("circle.prompt.tangent1"));
    expect(seen[2]).toContain(t("circle.prompt.tangent2"));
    expect(seen[3]).toContain(t("circle.prompt.radius"));
    expect(seen[3]).not.toContain(t("solid.prompt.baseRadius"));
  });

  it("tangent to two LINES at a radius, in the corner the picks name — a circle, as CIRCLE draws", async () => {
    const h = harness();
    await CORNER(h);
    await drive(h, circleCommand, ["Ttr", "5,0", "0,5", "3"]);
    const [c] = made(h.drawing);
    expect(made(h.drawing)).toHaveLength(1);
    expect(c!.type).toBe("circle");
    near(c!.center, { x: 3, y: 3 });
    expect(c!.radius).toBe(3);
    expect(c!.layerId).toBe(h.drawing.activeLayer);
  });

  it("the SECOND pick chooses as much as the first — two crossing lines, four corners", async () => {
    const h = harness();
    await drive(h, lineCommand, ["-20,0", "20,0", ""]);
    await drive(h, lineCommand, ["0,-20", "0,20", ""]);
    await drive(h, circleCommand, ["Ttr", "5,0", "0,-5", "3"]);
    await drive(h, circleCommand, ["Ttr", "-5,0", "0,-5", "3"]);
    await drive(h, circleCommand, ["Ttr", "-5,0", "0,5", "3"]);
    await drive(h, circleCommand, ["Ttr", "5,0", "0,5", "3"]);
    const [a, b, c, d] = made(h.drawing);
    near(a!.center, { x: 3, y: -3 });
    near(b!.center, { x: -3, y: -3 });
    near(c!.center, { x: -3, y: 3 });
    near(d!.center, { x: 3, y: 3 });
  });

  it("tangent to a line and a CIRCLE, nearest the picks", async () => {
    const h = harness();
    await drive(h, lineCommand, ["-20,0", "20,0", ""]);
    await drive(h, circleCommand, ["0,4", "1"]);
    await drive(h, circleCommand, ["Ttr", "2,0", "1,4", "2"]);
    // On y = 2, and 1 + 2 from (0, 4): x = +√5, the side both picks are on.
    const [c] = made(h.drawing, 1);
    near(c!.center, { x: Math.sqrt(5), y: 2 });
    expect(c!.radius).toBe(2);
  });

  it("tangent to two CIRCLES: the side the picks are on", async () => {
    // Radius 2 at (0, 0) and (10, 0); a radius-4 circle outside both has its
    // centre 6 from each: x = 5, y = ±√11. Neither circle can hold it inside.
    const h = harness();
    await drive(h, circleCommand, ["0,0", "2"]);
    await drive(h, circleCommand, ["10,0", "2"]);
    await drive(h, circleCommand, ["Ttr", "0,2", "10,2", "4"]);
    await drive(h, circleCommand, ["Ttr", "0,-2", "10,-2", "4"]);
    const [above, below] = made(h.drawing, 2);
    near(above!.center, { x: 5, y: Math.sqrt(11) });
    near(below!.center, { x: 5, y: -Math.sqrt(11) });
    for (const c of [above!, below!]) {
      expect(c.radius).toBe(4);
      // Tangent, stated as distances: the sum of the radii from each centre.
      expect(Math.hypot(c.center.x, c.center.y)).toBeCloseTo(6, 9);
      expect(Math.hypot(c.center.x - 10, c.center.y)).toBeCloseTo(6, 9);
    }
  });

  it("an ARC counts as its whole circle", async () => {
    const h = harness();
    await drive(h, lineCommand, ["-20,0", "20,0", ""]);
    // The lower-left quarter of the radius-1 circle about (0, 4).
    const m = { x: -Math.SQRT1_2, y: 4 - Math.SQRT1_2 };
    await drive(h, arcCommand, ["-1,4", `${m.x},${m.y}`, "0,3"]);
    expect([...h.drawing.modelSpace().all()].map((e) => e.type)).toEqual(["line", "arc"]);
    await drive(h, circleCommand, ["Ttr", "2,0", `${m.x},${m.y}`, "2"]);
    // Tangent to the line (y = 2) and outside the arc's circle (3 from its
    // centre) — the tangent point need not lie on the arc's own span.
    const [c] = made(h.drawing);
    expect(c!.center.y).toBeCloseTo(2, 9);
    expect(Math.hypot(c!.center.x, c!.center.y - 4)).toBeCloseTo(3, 9);
  });

  describe("refusals", () => {
    it("no tangent circle at that radius is refused, NAMING the radius, and nothing is made", async () => {
      const h = harness();
      // Two parallel lines 10 apart: a radius-2 circle cannot touch both.
      await drive(h, lineCommand, ["0,0", "20,0", ""]);
      await drive(h, lineCommand, ["0,10", "20,10", ""]);
      await drive(h, circleCommand, ["Ttr", "5,0", "5,10", "2"]);
      expect(h.echoes).toContain(t("circle.refuse.noTangentCircle", { radius: fmtLen(2) }));
      expect(circles(h.drawing)).toEqual([]);
    });

    it("a zero radius is refused with a reason and re-asked", async () => {
      const h = harness();
      await CORNER(h);
      await drive(h, circleCommand, ["Ttr", "5,0", "0,5", "0", "3"]);
      expect(h.echoes).toContain(t("circle.validate.radius"));
      near(made(h.drawing)[0]!.center, { x: 3, y: 3 });
    });

    it("empty space, and something that is not a line, arc or circle, are refused", async () => {
      const h = harness();
      await CORNER(h);
      await drive(h, circleCommand, ["Ttr", "50,50"]);
      expect(h.echoes).toContain(t("echo.nothingThere"));
      await drive(h, rectangleCommand, ["30,30", "40,40"]);
      await drive(h, circleCommand, ["Ttr", "35,30"]);
      expect(h.echoes).toContain(t("circle.refuse.notTangentable"));
      expect(circles(h.drawing)).toEqual([]);
    });
  });

  describe("on a UCS moved, tilted and turned in its plane", () => {
    const ROOF: Ucs = withOrigin(rotatedAboutX(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 4 });
    const SKEW: Ucs = { ...rotatedAboutZ(rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), 0.5), origin: { x: 2, y: 3, z: 4 } };
    const PLAN30: Ucs = withOrigin(rotatedAboutZ(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 0 });
    for (const { name, u } of [
      { name: "the 30° roof", u: ROOF },
      { name: "a compound tilt turned in its plane", u: SKEW },
      { name: "a plan UCS turned 30°", u: PLAN30 },
    ]) {
      it(`on ${name}, Ttr is the circle the DEFAULT flow draws at the tangent centre, stated by hand`, async () => {
        // The corner, drawn ON that plane in its UCS; the Ttr circle sits 3
        // along both of the UCS's axes from it. The default flow — centre and
        // radius — shares none of Ttr's code, so the two agreeing is a
        // comparison, not a run of the same arithmetic twice.
        const ttr = harness();
        ttr.drawing.setUcs(u);
        await CORNER(ttr);
        await drive(ttr, circleCommand, ["Ttr", "5,0", "0,5", "3"]);
        const plain = harness();
        plain.drawing.setUcs(u);
        await drive(plain, circleCommand, ["3,3", "3"]);
        const [a] = made(ttr.drawing);
        const [b] = made(plain.drawing);
        near(a!.center, b!.center);
        expect(a!.radius).toBe(3);
        expect(a!.elevation ?? 0).toBeCloseTo(b!.elevation ?? 0, 12);
        expect(a!.normal).toEqual(b!.normal);
      });
    }
  });

  describe("live preview", () => {
    it("the radius under the cursor previews the tangent circle", async () => {
      const h = harness();
      await CORNER(h);
      const running = h.session.run(circleCommand);
      for (const l of ["Ttr", "5,0", "0,5"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      // The radius is measured from the second pick, (0, 5): 2 away.
      h.session.pointerMove({ x: 2, y: 5 });
      const lines = h.session.ghost.paths(0.01).lines;
      const ring = lines[lines.length - 1]!;
      for (const q of ring) expect(Math.hypot(q.x - 2, q.y - 2)).toBeCloseTo(2, 6);
      h.session.cancel();
      await running;
    });

    it("the object under the cursor is highlighted at the tangent prompt, as FILLET's is", async () => {
      const h = harness();
      await CORNER(h);
      const running = h.session.run(circleCommand);
      await settle();
      h.session.submitText("Ttr");
      await settle();
      h.session.pointerMove({ x: 5, y: 0 });
      const lines = h.session.ghost.paths(0.01).lines;
      // The X-axis line, ghosted end to end.
      expect(lines.some((l) => l.some((q) => q.x === 20 && q.y === 0) && l.some((q) => q.x === 0 && q.y === 0))).toBe(true);
      h.session.cancel();
      await running;
    });
  });
});
