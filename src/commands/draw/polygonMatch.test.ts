import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, type Entity } from "../../engine/scene/entity";
import { defaultLayers } from "../../engine/scene/layer";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { MAX_SIDES, polygonFromEdge, polygonPoints } from "./polygonCommand";
import { appearanceOf, differences, withMatched } from "../modify/matchPropCommand";

/**
 * §5.11's POLYGON and §6.14's MATCHPROP — two more of §15's twelve refusals,
 * specified before being built.
 *
 * ⚠ The tests that matter are about the two things each spec had to DECIDE:
 * whether a polygon's radius is across-corners or across-flats and what sets its
 * rotation, and whether MATCHPROP copies a property or the value it resolves to.
 */
const P = (x: number, y: number) => ({ x, y });
const near = (a: number, b: number, digits = 9) => expect(a).toBeCloseTo(b, digits);

async function run(d: Drawing, id: string, answers: string[]): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get(id)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

describe("POLYGON's geometry", () => {
  it("puts INSCRIBED vertices on the circle through the picked point", () => {
    // A bolt circle: the drafter has the across-CORNERS measurement.
    const pts = polygonPoints(P(0, 0), P(10, 0), 6, false);
    expect(pts).toHaveLength(6);
    for (const p of pts) near(Math.hypot(p.x, p.y), 10, 9);
  });

  it("puts CIRCUMSCRIBED edge MIDPOINTS on it, so the radius is across-flats", () => {
    // An across-flats hexagon: the vertices are FURTHER out than the pick, by
    // 1/cos(π/n). Asserting the midpoint is what tells the two apart — asserting
    // only the vertex radius would pass for either with a different number.
    const pts = polygonPoints(P(0, 0), P(10, 0), 6, true);
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    // ⚠ The midpoint's DIRECTION, not just its distance. A mutation removing the
    // half-step rotation survived a version that asserted only `|mid| === 10` —
    // every edge midpoint of a regular polygon is at the same radius, so that
    // assertion was symmetric in exactly the thing under test. Where the flat
    // POINTS is the whole difference.
    near(mid.x, 10, 9);
    near(mid.y, 0, 9);
    near(Math.hypot(pts[0].x, pts[0].y), 10 / Math.cos(Math.PI / 6), 9);
  });

  it("takes its ROTATION from the radius point", () => {
    // §5.11: a regular polygon has no other way to say which way up it is, and
    // one that ignored the angle would come out square-on however it was drawn.
    const flat = polygonPoints(P(0, 0), P(10, 0), 4, false);
    const turned = polygonPoints(P(0, 0), P(0, 10), 4, false);
    near(flat[0].x, 10);
    near(flat[0].y, 0);
    near(turned[0].x, 0);
    near(turned[0].y, 10);
  });

  it("builds an EDGE polygon to the LEFT of the edge given", () => {
    // Two picks fully determine it (§5.11) — the alternative is a third prompt
    // asking a question the drafter already answered by which end came first.
    const pts = polygonFromEdge(P(0, 0), P(10, 0), 4);
    expect(pts).toHaveLength(4);
    near(pts[0].x, 0);
    near(pts[1].x, 10);
    // The square rises, rather than dropping below the edge.
    expect(pts[2].y).toBeGreaterThan(0);
    expect(pts[3].y).toBeGreaterThan(0);
  });

  it("makes every EDGE the same length, which is what regular means", () => {
    const pts = polygonFromEdge(P(0, 0), P(4, 0), 5);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      near(Math.hypot(b.x - a.x, b.y - a.y), 4, 6);
    }
  });
});

describe("the POLYGON command", () => {
  const drawing = () => new Drawing("d", "D");

  it("commits ONE closed polyline, not a polygon entity", async () => {
    // §5.11: what a drafter needs afterwards is OFFSET, FILLET, HATCH and grip
    // editing, and §5.2's polyline already does all four.
    const d = drawing();
    await run(d, "draw.polygon", ["6", "0,0", "Inscribed", "10,0"]);
    const made = [...d.all()];
    expect(made).toHaveLength(1);
    expect(made[0].type).toBe("polyline");
    expect((made[0] as Extract<Entity, { type: "polyline" }>).closed).toBe(true);
    expect((made[0] as Extract<Entity, { type: "polyline" }>).vertices).toHaveLength(6);
  });

  it("refuses fewer than three sides and more than the ceiling", async () => {
    const d = drawing();
    const log = await run(d, "draw.polygon", ["2", "3", "0,0", "Inscribed", "10,0"]);
    expect(log.join(" ")).toMatch(/A whole number of sides, 3 to 1024/);
    // And the retry went through, so the refusal re-prompted rather than ending.
    expect([...d.all()]).toHaveLength(1);
    expect(MAX_SIDES).toBe(1024);
  });

  it("takes an EDGE instead of a center", async () => {
    const d = drawing();
    await run(d, "draw.polygon", ["4", "Edge", "0,0", "10,0"]);
    const pl = [...d.all()][0] as Extract<Entity, { type: "polyline" }>;
    expect(pl.vertices).toHaveLength(4);
    near(pl.vertices[1].x, 10, 6);
  });
});

describe("MATCHPROP copies the PROPERTY, not the resolved value", () => {
  const source = (over: Partial<Entity> = {}) =>
    ({ ...makeLine("s", P(0, 0), P(1, 0), "A-WALL"), ...over }) as Entity;

  it("keeps ByLayer as ByLayer", () => {
    // ⚠ §7.1 makes "ByLayer" and the layer's actual colour two different things.
    // Flattening would quietly sever every target from its layer — the opposite
    // of what a drafter matching two objects wants.
    const from = appearanceOf(source());
    expect(from.color).toBe("ByLayer");
    const target = makeCircle("c", P(0, 0), 5, "0");
    const out = withMatched(target, from);
    expect(out.color).toBe("ByLayer");
    expect(out.layerId).toBe("A-WALL");
  });

  it("does not copy GEOMETRY — a circle matched to a line is still a circle", () => {
    const out = withMatched(makeCircle("c", P(2, 2), 5, "0"), appearanceOf(source()));
    expect(out.type).toBe("circle");
    expect((out as Extract<Entity, { type: "circle" }>).radius).toBe(5);
  });

  it("REMOVES a plot style the source does not have", () => {
    // ⚠ Copying four properties and silently keeping the fifth would leave two
    // objects that look identical on screen and PLOT differently — the one
    // difference a drafter cannot see, which is what MATCHPROP is used to remove.
    const target = { ...makeCircle("c", P(0, 0), 5, "0"), plotStyle: "Heavy" } as Entity;
    const out = withMatched(target, appearanceOf(source())) as unknown as Record<string, unknown>;
    expect(out.plotStyle).toBeUndefined();
  });

  it("carries a plot style the source DOES have", () => {
    const from = appearanceOf(source({ plotStyle: "Faint" } as Partial<Entity>));
    expect(withMatched(makeCircle("c", P(0, 0), 5, "0"), from).plotStyle).toBe("Faint");
  });

  it("names exactly what differs, for the echo", () => {
    const a = appearanceOf(source());
    const b = appearanceOf(source({ layerId: "0", color: "#ff0000" } as Partial<Entity>));
    expect(differences(a, b).sort()).toEqual(["color", "layer"]);
    expect(differences(a, a)).toEqual([]);
  });
});

describe("the MATCHPROP command", () => {
  function furnished(): Drawing {
    const d = new Drawing("d", "D");
    d.setLayers([...defaultLayers(), { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL" }]);
    d.add({ ...makeLine("src", P(0, 0), P(10, 0), "A-WALL"), color: "#ff0000" } as Entity);
    d.add(makeCircle("t1", P(0, 5), 2, "0"));
    d.add(makeCircle("t2", P(0, 9), 2, "0"));
    return d;
  }

  it("puts the source's appearance onto the selection", async () => {
    const d = furnished();
    d.setSelection(["t1", "t2"]);
    await run(d, "modify.matchprop", ["5,0", ""]);
    for (const id of ["t1", "t2"]) {
      expect(d.get(id)!.layerId).toBe("A-WALL");
      expect(d.get(id)!.color).toBe("#ff0000");
    }
    // And the SOURCE is untouched.
    expect(d.get("src")!.color).toBe("#ff0000");
  });

  it("EXCLUDES the source from its own targets", async () => {
    // The one object a drafter can be certain they did not mean — and including
    // it would make an ALL selection quietly a no-op on it.
    // ⚠ Asserted on the FULL sentence. A mutation that stopped excluding the
    // source survived `/2 objects matched/`, because the source already matches
    // itself and drops out of `changed` anyway — the count is identical either
    // way and only the tail differs. "2 objects matched." and "2 objects
    // matched — 1 already did." are the two answers.
    const d = furnished();
    const log = await run(d, "modify.matchprop", ["5,0", "ALL", ""]);
    expect(log.join(" ")).toContain("2 objects matched.");
    expect(log.join(" ")).not.toMatch(/already did/);
  });

  it("says so when they ALREADY match, rather than doing nothing quietly", async () => {
    // "Nothing happened" and "they already matched" look identical, and only one
    // of them means the command worked.
    // ⚠ The target is WINDOWED, not preselected: since 2026-09-29 a single
    // preselected object is the SOURCE (§6.14), which is what this test used
    // to set up by accident as a target.
    const d = furnished();
    await run(d, "modify.matchprop", ["5,0", "W -3,2 3,8", ""]);
    const log = await run(d, "modify.matchprop", ["5,0", "W -3,2 3,8", ""]);
    expect(log.join(" ")).toMatch(/already match/);
  });

  it("a SINGLE preselected object is the SOURCE, and the targets are then asked for (§6.14)", async () => {
    // Owner, 2026-09-29. No source pick is asked for: the typed lines below are
    // the TARGET prompt's, and the source is the preselection.
    const d = furnished();
    d.setSelection(["src"]);
    const log = await run(d, "modify.matchprop", ["W -3,2 3,8", ""]);
    expect(d.get("t1")!.layerId).toBe("A-WALL");
    expect(d.get("t1")!.color).toBe("#ff0000");
    // t2 was not in the window, and the preselected source did not answer the
    // target prompt as well.
    expect(d.get("t2")!.layerId).toBe("0");
    expect(log.join(" ")).toContain("1 object matched.");
  });
});
