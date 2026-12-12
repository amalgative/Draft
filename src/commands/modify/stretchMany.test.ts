import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  type CircleEntity,
  type DimensionEntity,
  type Entity,
  type HatchEntity,
  type LineEntity,
  type PointEntity,
  type PolylineEntity,
} from "../../engine/scene/entity";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { makeHatchFields } from "../../engine/scene/hatch";
import { boxCapture, stretchEntity } from "../../engine/geometry/stretch";
import { historyFor } from "../../engine/commands/historyFor";
import { stretchCommand } from "./stretchArrayCommands";
import { pt, type Point } from "../../engine/geometry/vec";
import type { SelectionWindow } from "../../engine/scene/selectionWindow";
import type { Bounds } from "../../engine/viewport/camera";
import type { CommandDef } from "../types";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * §6.6 STRETCH over SEVERAL objects at once (reported 2026-10-30: "if I select
 * multiple items at once for the STRETCH command they all stretch along the
 * bound of the selection box").
 *
 * What was wrong, measured before the fix with the drives below:
 *
 * - **A pre-selection was ignored.** Drag a crossing window over the right half
 *   of a plan, type `S`: STRETCH asked to select again with the selection still
 *   lit, and an Enter there stretched nothing and said nothing.
 * - **Only the LAST window counted — and said nothing.** Two crossing windows in
 *   one selection: the first one's objects were found ("1 found"), counted, and
 *   did not move. The owner ruled (2026-10-30) that the last window IS the rule,
 *   as in the reference application; what was wrong is the silence, so the
 *   command line now says how many selected objects it left alone.
 * - **A crossing POLYGON was refused** for having no crossing window.
 * - **A point moved whether or not it was inside**, so a point picked by a
 *   click was carried along by a window nowhere near it.
 * - **A free dimension did not stretch.** It moved whole if its line point was
 *   caught and not at all otherwise, so it kept reading the old length.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (m) => echoes.push(m),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

/** What a 2D marquee leaves behind when the drafter drags it with no command running. */
function idleMarquee(d: Drawing, box: Bounds, crossing = true): void {
  const found = crossing ? d.pickCrossing(box) : d.pickWindow(box);
  const window: SelectionWindow = { box, crossing };
  d.setSelection(
    found.map((e) => e.id),
    [window],
  );
}

const line = (d: Drawing, id: string): LineEntity => d.get(id) as LineEntity;
const poly = (d: Drawing, id: string): PolylineEntity => d.get(id) as PolylineEntity;
const xy = (p: Point) => [p.x, p.y];

/** Two lines and an open polyline, each with its right end at x = 10. */
function threeObjects(d: Drawing): void {
  d.add(makeLine("A", pt(0, 0), pt(10, 0), d.activeLayer));
  d.add(makeLine("B", pt(0, 5), pt(10, 5), d.activeLayer));
  d.add(
    makePolyline(
      "P",
      [
        { x: 0, y: 10, bulge: 0 },
        { x: 10, y: 10, bulge: 0.5 },
        { x: 10, y: 15, bulge: 0 },
      ],
      false,
      d.activeLayer,
    ),
  );
}

/** The right half of `threeObjects`, as one crossing window. */
const RIGHT_HALF: Bounds = { minX: 5, minY: -1, maxX: 15, maxY: 20 };

function expectThreeStretched(d: Drawing, by: number): void {
  expect(xy(line(d, "A").a)).toEqual([0, 0]);
  expect(xy(line(d, "A").b)).toEqual([10 + by, 0]);
  expect(xy(line(d, "B").a)).toEqual([0, 5]);
  expect(xy(line(d, "B").b)).toEqual([10 + by, 5]);
  expect(poly(d, "P").vertices.map(xy)).toEqual([
    [0, 10],
    [10 + by, 10],
    [10 + by, 15],
  ]);
  // The arc span keeps its curvature definition (§6.6).
  expect(poly(d, "P").vertices[1]!.bulge).toBe(0.5);
}

describe("§6.6 STRETCH stretches EVERY selected object by the window", () => {
  it("⚠⚠ a PRE-SELECTION swept by a crossing window stretches all three, with a typed @20,0", async () => {
    // The noun-verb order: drag the window, THEN type S. This asked to select
    // again and stretched nothing.
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    idleMarquee(drawing, RIGHT_HALF);
    expect(drawing.selected.size).toBe(3);
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    expectThreeStretched(drawing, 20);
    expect(echoes).toContain("3 objects stretched.");
  });

  it("the same three, selected INSIDE the command with one crossing window", async () => {
    const { drawing, session } = harness();
    threeObjects(drawing);
    await run(session, stretchCommand, ["C 5,-1 15,20", "", "0,0", "@20,0"]);
    expectThreeStretched(drawing, 20);
  });

  it("⚠⚠ TWO crossing windows: only the LAST one's points move, and the rest is SAID", async () => {
    // The owner's ruling (2026-10-30): the last window decides; the first only
    // adds A to the selection. A is found, has no point in the last window,
    // and is left — and the command line says so rather than leaving "2 found,
    // 1 stretched" to read as a fault.
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    await run(session, stretchCommand, ["C 5,-1 15,1", "C 5,4 15,6", "", "0,0", "@20,0"]);
    expect(xy(line(drawing, "A").b)).toEqual([10, 0]);
    expect(xy(line(drawing, "B").b)).toEqual([30, 5]);
    // Not swept by either, so not selected and untouched.
    expect(poly(drawing, "P").vertices.map(xy)[1]).toEqual([10, 10]);
    expect(echoes).toContain(
      "1 selected object has no points inside the last window and was not stretched.",
    );
    expect(echoes).toContain("1 object stretched.");
  });

  it("⚠⚠ the LAST window wins even where an earlier one covered the SAME object's other end", async () => {
    // Window 1 takes A's LEFT end, window 2 its RIGHT end. Under the last-window
    // rule only the right end moves: a stretch, not a move of the whole line.
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    await run(session, stretchCommand, ["C -1,-1 1,1", "C 9,-1 11,1", "", "0,0", "@20,0"]);
    expect([xy(line(drawing, "A").a), xy(line(drawing, "A").b)]).toEqual([[0, 0], [30, 0]]);
    expect(echoes.join("\n")).not.toContain("inside the last window");
  });

  it("⚠ the sentence counts in its plural, and in French", async () => {
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    // The first window takes A and B; the last only P's right end.
    await run(session, stretchCommand, ["C 5,-1 15,6", "C 5,9 15,16", "", "0,0", "@20,0"]);
    expect(echoes).toContain(
      "2 selected objects have no points inside the last window and were not stretched.",
    );
    setLanguageSource(() => "fr-FR");
    try {
      const fr = harness();
      threeObjects(fr.drawing);
      await run(fr.session, stretchCommand, ["C 5,-1 15,6", "C 5,9 15,16", "", "0,0", "@20,0"]);
      expect(fr.echoes).toContain(
        "2 objets sélectionnés n'ont aucun point dans la dernière fenêtre et n'ont pas été étirés.",
      );
    } finally {
      resetLanguageSource();
    }
  });

  it("⚠ a crossing POLYGON is a window, and was refused as having none", async () => {
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    await run(session, stretchCommand, ["CP", "5,-1", "15,-1", "15,20", "5,20", "", "", "0,0", "@20,0"]);
    expect(echoes.join("\n")).not.toContain("STRETCH needs a crossing window");
    expectThreeStretched(drawing, 20);
  });

  it("⚠⚠ a rectangle of four LINES half inside stretches as one shape — every corner stays joined", async () => {
    const { drawing, session } = harness();
    const L = drawing.activeLayer;
    drawing.add(makeLine("bottom", pt(0, 0), pt(10, 0), L));
    drawing.add(makeLine("right", pt(10, 0), pt(10, 10), L));
    drawing.add(makeLine("top", pt(10, 10), pt(0, 10), L));
    drawing.add(makeLine("left", pt(0, 10), pt(0, 0), L));
    idleMarquee(drawing, { minX: 5, minY: -1, maxX: 15, maxY: 11 });
    // The left side is not crossed, so it is not even selected.
    expect([...drawing.selected].sort()).toEqual(["bottom", "right", "top"]);
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    expect([xy(line(drawing, "bottom").a), xy(line(drawing, "bottom").b)]).toEqual([[0, 0], [30, 0]]);
    expect([xy(line(drawing, "right").a), xy(line(drawing, "right").b)]).toEqual([[30, 0], [30, 10]]);
    expect([xy(line(drawing, "top").a), xy(line(drawing, "top").b)]).toEqual([[30, 10], [0, 10]]);
    expect([xy(line(drawing, "left").a), xy(line(drawing, "left").b)]).toEqual([[0, 10], [0, 0]]);
  });

  it("⚠ a circle crossed by the window moves only if its CENTRE is inside", async () => {
    const { drawing, session } = harness();
    const L = drawing.activeLayer;
    threeObjects(drawing);
    // Centre inside the window: moves whole, radius unchanged.
    drawing.add(makeCircle("in", pt(12, 2), 2, L));
    // Crossed by the window's left edge, centre outside: stays.
    drawing.add(makeCircle("out", pt(3, 2), 3, L));
    idleMarquee(drawing, RIGHT_HALF);
    expect(drawing.selected.has("in")).toBe(true);
    expect(drawing.selected.has("out")).toBe(true);
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    const inC = drawing.get("in") as CircleEntity;
    const outC = drawing.get("out") as CircleEntity;
    expect([...xy(inC.center), inC.radius]).toEqual([32, 2, 2]);
    expect([...xy(outC.center), outC.radius]).toEqual([3, 2, 3]);
    expectThreeStretched(drawing, 20);
  });

  it("⚠⚠ the whole stretch is ONE undo step", async () => {
    const { drawing, session } = harness();
    threeObjects(drawing);
    idleMarquee(drawing, RIGHT_HALF);
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    expectThreeStretched(drawing, 20);
    historyFor(drawing).undo();
    expectThreeStretched(drawing, 0);
    historyFor(drawing).redo();
    expectThreeStretched(drawing, 20);
  });

  it("⚠ a typed displacement @10,0 from a typed base point", async () => {
    const { drawing, session } = harness();
    threeObjects(drawing);
    idleMarquee(drawing, RIGHT_HALF);
    await run(session, stretchCommand, ["100,100", "@10,0"]);
    expectThreeStretched(drawing, 10);
  });

  it("⚠ a pre-selection made WITHOUT a window is set aside with a sentence, and a window is asked for", async () => {
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    // ALL, or clicks: no window.
    drawing.setSelection(["A", "B", "P"]);
    await run(session, stretchCommand, ["C 5,-1 15,20", "", "0,0", "@20,0"]);
    expect(echoes).toContain(
      "That selection was not swept with a window, so STRETCH cannot tell which points to move. Select the objects with a crossing window.",
    );
    expectThreeStretched(drawing, 20);
  });

  it("⚠ a POINT picked by a click, outside every window, stays where it is", async () => {
    const { drawing, session } = harness();
    threeObjects(drawing);
    drawing.add(makePoint("Q", pt(-50, -50), drawing.activeLayer));
    const running = session.run(stretchCommand);
    await settle();
    session.pointerPickMany(["Q"]);
    for (const l of ["C 5,-1 15,20", "", "0,0", "@20,0"]) {
      await settle();
      session.submitText(l);
    }
    await settle();
    session.cancel();
    await running;
    expect(xy((drawing.get("Q") as PointEntity).at)).toEqual([-50, -50]);
    expectThreeStretched(drawing, 20);
  });

  it("⚠ with ONE window the sentence says 'the window', not 'the last window'", async () => {
    // The point is picked by a click and the only window is the crossing one:
    // there is no "last" for the drafter to have meant.
    const { drawing, session, echoes } = harness();
    threeObjects(drawing);
    drawing.add(makePoint("Q", pt(-50, -50), drawing.activeLayer));
    const running = session.run(stretchCommand);
    await settle();
    session.pointerPickMany(["Q"]);
    for (const l of ["C 5,-1 15,20", "", "0,0", "@20,0"]) {
      await settle();
      session.submitText(l);
    }
    await settle();
    session.cancel();
    await running;
    expect(echoes).toContain("1 selected object has no points inside the window and was not stretched.");
    expect(echoes.join("\n")).not.toContain("last window");
    setLanguageSource(() => "fr-FR");
    try {
      const fr = harness();
      threeObjects(fr.drawing);
      fr.drawing.add(makePoint("Q", pt(-50, -50), fr.drawing.activeLayer));
      const r = fr.session.run(stretchCommand);
      await settle();
      fr.session.pointerPickMany(["Q"]);
      for (const l of ["C 5,-1 15,20", "", "0,0", "@20,0"]) {
        await settle();
        fr.session.submitText(l);
      }
      await settle();
      fr.session.cancel();
      await r;
      expect(fr.echoes).toContain(
        "1 objet sélectionné n'a aucun point dans la fenêtre et n'a pas été étiré.",
      );
    } finally {
      resetLanguageSource();
    }
  });
});

describe("§6.6 dimensions stretch by their DEFINITION POINTS", () => {
  function addDim(d: Drawing, id: string, fields: ReturnType<typeof makeDimensionFields>): void {
    const e: DimensionEntity = { id, layerId: d.activeLayer, ...DEFAULT_APPEARANCE, ...fields };
    d.add(e);
  }

  it("⚠⚠ a FREE linear dimension whose second point is inside re-measures — 10 becomes 30", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), drawing.activeLayer));
    addDim(
      drawing,
      "D",
      makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(5, -5), { axis: "horizontal", measurement: 10 }),
    );
    // Over the right ends only: the dimension LINE point (5,-5) is outside.
    idleMarquee(drawing, { minX: 8, minY: -1, maxX: 15, maxY: 1 });
    expect([...drawing.selected].sort()).toEqual(["A", "D"]);
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    const dim = drawing.get("D") as DimensionEntity;
    expect(xy(dim.origin1)).toEqual([0, 0]);
    expect(xy(dim.origin2)).toEqual([30, 0]);
    expect(xy(dim.linePoint)).toEqual([5, -5]);
    expect(dim.measurement).toBeCloseTo(30, 9);
    expect(xy(line(drawing, "A").b)).toEqual([30, 0]);
  });

  it("an ATTACHED dimension follows its line and re-measures", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), drawing.activeLayer));
    addDim(
      drawing,
      "D",
      makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(5, -5), {
        axis: "horizontal",
        measurement: 10,
        ref1: { entityId: "A", gripIndex: 0 },
        ref2: { entityId: "A", gripIndex: 2 },
      }),
    );
    idleMarquee(drawing, { minX: 8, minY: -1, maxX: 15, maxY: 1 });
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    const dim = drawing.get("D") as DimensionEntity;
    expect(xy(dim.origin2)).toEqual([30, 0]);
    expect(dim.measurement).toBeCloseTo(30, 9);
  });

  it("⚠ an ATTACHED dimension wholly inside with its line moves ONCE — the line point is not carried twice", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), drawing.activeLayer));
    addDim(
      drawing,
      "D",
      makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(5, -5), {
        axis: "horizontal",
        measurement: 10,
        ref1: { entityId: "A", gripIndex: 0 },
        ref2: { entityId: "A", gripIndex: 2 },
      }),
    );
    idleMarquee(drawing, { minX: -1, minY: -10, maxX: 15, maxY: 1 });
    await run(session, stretchCommand, ["0,0", "@20,0"]);
    const dim = drawing.get("D") as DimensionEntity;
    expect([xy(dim.origin1), xy(dim.origin2), xy(dim.linePoint)]).toEqual([[20, 0], [30, 0], [25, -5]]);
    expect(dim.measurement).toBeCloseTo(10, 9);
  });
});

describe("§6.6 the per-kind rules that changed", () => {
  const caught = boxCapture({ minX: 5, minY: -1, maxX: 15, maxY: 20 });

  it("a point outside the window is left alone", () => {
    expect(stretchEntity(makePoint("Q", pt(-50, -50), "0"), caught, 20, 0)).toBeNull();
    const inside = stretchEntity(makePoint("Q", pt(10, 0), "0"), caught, 20, 0) as PointEntity;
    expect(xy(inside.at)).toEqual([30, 0]);
  });

  it("a hatch with NO boundary to follow stretches its loop points like a polyline", () => {
    const h: Entity = {
      id: "H",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [[pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]]),
    };
    const out = stretchEntity(h, caught, 20, 0) as HatchEntity;
    expect(out.loops[0]!.map(xy)).toEqual([[0, 0], [30, 0], [30, 10], [0, 10]]);
    // Partly caught: the pattern stays where it was.
    expect(xy(out.patternOrigin)).toEqual(xy((h as HatchEntity).patternOrigin));
  });

  it("an image MOVES when its insertion corner is caught, and is never deformed", () => {
    const image = (at: Point): Entity => ({
      id: "I",
      type: "image",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "def",
      at,
      u: pt(4, 0),
      v: pt(0, 3),
      brightness: 50,
      contrast: 50,
      fade: 0,
      shown: true,
    });
    const moved = stretchEntity(image(pt(10, 0)), caught, 20, 0) as Extract<Entity, { type: "image" }>;
    expect([xy(moved.at), xy(moved.u), xy(moved.v)]).toEqual([[30, 0], [4, 0], [0, 3]]);
    expect(stretchEntity(image(pt(0, 0)), caught, 20, 0)).toBeNull();
  });

  it("an ASSOCIATIVE hatch is left to the boundary it follows", () => {
    const h: Entity = {
      id: "H",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(["B"], [[pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]]),
    };
    expect(stretchEntity(h, caught, 20, 0)).toBeNull();
  });
});
