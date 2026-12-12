import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import { copyCommand, moveCommand, scaleCommand } from "./modify/transformCommands";
import { alignCommand, move3dCommand } from "./draw3d/alignCommands";
import { copyClipCommand, pasteClipCommand } from "./edit/clipboardCommands";
import { layoutCommand, mviewCommand } from "./layout/layoutCommands";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type ViewportEntity } from "../engine/scene/entity";
import { MODEL_SPACE, makeViewportFields, viewportRect, type Layout } from "../engine/scene/layout";
import { pt, type Point } from "../engine/geometry/vec";
import { planeToPlan, rotatedAboutX, worldPoint, constructionElevation, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import { keepViewportsOnSheet } from "./planeGuard";

/**
 * ⛔⛔ **A layout viewport always lies in its sheet's plane, at elevation 0**
 * (fix/066-viewport-stays-on-sheet; spec.md §9, §16.1, §16.8).
 *
 * fix/066-move-count-viewports made every TURN that would put a viewport off its
 * sheet refuse (`refuseViewportOffSheet`). Two more ways off were flagged there
 * and measured here, on main, before anything changed:
 *
 * - **BORN off it.** `stampForCommit` gave every NEW entity the current
 *   elevation and, on a tilted UCS, the UCS's normal — a viewport included. So
 *   MVIEW (two corners, `Fit` and the presets the Sheet panel answers it with)
 *   and LAYOUT ▸ Fit made a window carrying ELEV, or a lifted UCS origin, or a
 *   tilted plane. And on a tilted UCS MVIEW's corners are CONSTRUCTION-PLANE
 *   coordinates (§16.1), which it used as paper ones: the window landed away
 *   from where the drafter clicked.
 * - **LIFTED off it.** A move by a delta with a part along the sheet's normal —
 *   MOVE and COPY on a tilted UCS, 3DMOVE and ALIGN upward, PASTE under ELEV,
 *   SCALE about a base point above the sheet — wrote an `elevation`.
 *
 * ⚠⚠ **A move keeps the part ALONG the sheet and drops the part off it** —
 * rather than refusing — because a sheet is only ever seen and plotted from
 * above: the vertical part of a move changes nothing on it, so the sheet the
 * drafter gets is exactly the one they would see had it been kept. A TURN off
 * the sheet is different in kind, and stays refused: it foreshortens the
 * window, which no drop can undo.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Tilted 0.9 rad about X: the UCS's normal is not the sheet's. */
const TILTED: Ucs = rotatedAboutX(WORLD_UCS, 0.9);
/** The World UCS's plane, but with its origin lifted 5 off the sheet. */
const LIFTED: Ucs = { ...WORLD_UCS, name: null, origin: { x: 0, y: 0, z: 5 } };

type H = ReturnType<typeof harness>;
function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  // Model geometry for a fitted window to look at.
  drawing.add(makeLine(drawing.nextId(), pt(200, 100), pt(300, 150), drawing.activeLayer));
  const layout = drawing.addLayout("Sheet", { width: 420, height: 297 });
  expect(drawing.setActiveSpace(layout.id)).toBe(true);
  return { drawing, session, echoes, layout };
}

/** A sheet holding a plan viewport and a line beside it. */
function withViewport() {
  const h = harness();
  const vp = {
    id: h.drawing.nextId(),
    layerId: h.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(100, 80), 120, 80),
  } as ViewportEntity;
  h.drawing.add(vp);
  const line = makeLine(h.drawing.nextId(), pt(1, 2), pt(7, -1), h.drawing.activeLayer);
  h.drawing.add(line);
  return { ...h, vp, line };
}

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

const viewports = (layout: Layout): ViewportEntity[] =>
  [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
const errors = (h: H) => h.echoes.filter((e) => e.kind === "error").map((e) => e.text);

/** On the sheet: no plane of its own and no height above it. */
function expectOnSheet(v: Entity): void {
  expect(v.normal, `${v.id}'s normal`).toBeUndefined();
  expect(v.elevation, `${v.id}'s elevation`).toBeUndefined();
}

const near = (p: Point, q: Point) => {
  expect(p.x).toBeCloseTo(q.x, 9);
  expect(p.y).toBeCloseTo(q.y, 9);
};

/** Where a construction-plane point is on the SHEET — what the 2D pane drew the cursor at. */
const onPaper = (d: Drawing, x: number, y: number): Point => planeToPlan(d.ucs.current, d.currentElevation, pt(x, y));

/** The current state each creation is made under. */
const STATES: { name: string; set: (d: Drawing) => void }[] = [
  { name: "ELEV 10", set: (d) => (d.currentElevation = 10) },
  { name: "a UCS lifted 5 off the sheet", set: (d) => d.setUcs(LIFTED) },
  { name: "a tilted UCS", set: (d) => d.setUcs(TILTED) },
  {
    name: "a tilted UCS and ELEV 10",
    set: (d) => {
      d.setUcs(TILTED);
      d.currentElevation = 10;
    },
  },
];

describe("⛔⛔ a viewport is BORN on its sheet, whatever the UCS or ELEV", () => {
  for (const s of STATES) {
    describe(`under ${s.name}`, () => {
      it("MVIEW by two corners: on the sheet, at the corners the drafter picked", async () => {
        const h = harness();
        s.set(h.drawing);
        await drive(h, mviewCommand, ["10,20", "130,100"]);
        const [v, ...rest] = viewports(h.layout);
        expect(rest).toHaveLength(0);
        expectOnSheet(v!);
        // The corners as the 2D pane showed them, not the plane's own numbers.
        const a = onPaper(h.drawing, 10, 20);
        const b = onPaper(h.drawing, 130, 100);
        const r = viewportRect(v!);
        near({ x: r.minX, y: r.minY }, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) });
        near({ x: r.maxX, y: r.maxY }, { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) });
      });

      it("MVIEW ▸ Fit (the Sheet panel's 'one fitted window')", async () => {
        const h = harness();
        s.set(h.drawing);
        await drive(h, mviewCommand, ["Fit"]);
        const [v, ...rest] = viewports(h.layout);
        expect(rest).toHaveLength(0);
        expectOnSheet(v!);
        // Inside the sheet's dashed hardware line (ruled 2026-10-19): the sheet
        // has no margins and the drawing is in INCHES, the settings' default, so
        // a quarter of a unit in — where it was the whole paper before.
        expect(viewportRect(v!)).toEqual({ minX: 0.25, minY: 0.25, maxX: 419.75, maxY: 296.75 });
      });

      it("MVIEW ▸ 2 over two corners: both windows on the sheet, inside the corners picked", async () => {
        const h = harness();
        s.set(h.drawing);
        await drive(h, mviewCommand, ["2", "Vertical", "10,20", "130,100"]);
        const vs = viewports(h.layout);
        expect(vs).toHaveLength(2);
        const a = onPaper(h.drawing, 10, 20);
        const b = onPaper(h.drawing, 130, 100);
        const lo = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
        const hi = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };
        for (const v of vs) expectOnSheet(v);
        const rs = vs.map(viewportRect);
        near({ x: Math.min(...rs.map((r) => r.minX)), y: Math.min(...rs.map((r) => r.minY)) }, lo);
        near({ x: Math.max(...rs.map((r) => r.maxX)), y: Math.max(...rs.map((r) => r.maxY)) }, hi);
      });

      it("MVIEW ▸ 4 over the printable area", async () => {
        const h = harness();
        s.set(h.drawing);
        await drive(h, mviewCommand, ["4", ""]);
        const vs = viewports(h.layout);
        expect(vs).toHaveLength(4);
        for (const v of vs) expectOnSheet(v);
      });

      it("LAYOUT ▸ Fit, run from model space", async () => {
        const h = harness();
        expect(h.drawing.setActiveSpace(MODEL_SPACE)).toBe(true);
        s.set(h.drawing);
        await drive(h, layoutCommand, ["Fit", "Fitted", "ARCH-D"]);
        const fitted = h.drawing.layoutByName("Fitted")!;
        expect(fitted).toBeDefined();
        const [v, ...rest] = viewports(fitted);
        expect(rest).toHaveLength(0);
        expectOnSheet(v!);
      });
    });
  }

  it("MVIEW by two TYPED 3D corners on a tilted UCS: each corner where its own height puts it", async () => {
    // A typed third ordinate is a height above the UCS XY plane (§16.2), and on
    // a tilted plane the height moves where the point is seen from above.
    const h = harness();
    h.drawing.setUcs(TILTED);
    await drive(h, mviewCommand, ["10,20,5", "130,100,-3"]);
    const [v] = viewports(h.layout);
    expectOnSheet(v!);
    const a = planeToPlan(TILTED, 5, pt(10, 20));
    const b = planeToPlan(TILTED, -3, pt(130, 100));
    const r = viewportRect(v!);
    near({ x: r.minX, y: r.minY }, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) });
    near({ x: r.maxX, y: r.maxY }, { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) });
  });
});

describe("keepViewportsOnSheet", () => {
  it("drops a viewport's elevation even when it is ZERO — absent is the sheet, not 0", () => {
    const vp = { id: "v", layerId: "0", ...DEFAULT_APPEARANCE, ...makeViewportFields(pt(1, 1), 2, 2), elevation: 0 } as ViewportEntity;
    const [out] = keepViewportsOnSheet([vp]);
    expect("elevation" in out!).toBe(false);
  });

  it("leaves everything that is not a viewport exactly as it came — the same object", () => {
    const line = { ...makeLine("l", pt(0, 0), pt(1, 1), "0"), elevation: 4 };
    const list = [line];
    expect(keepViewportsOnSheet(list)).toBe(list);
  });
});

describe("⛔⛔ a move keeps a viewport ON its sheet: the part along it, and none off it", () => {
  const centre = (h: ReturnType<typeof withViewport>) => (h.drawing.get(h.vp.id) as ViewportEntity).center;
  /** What a construction-plane delta is on the sheet — its world vector, seen from above. */
  const sheetDelta = (d: Drawing, x: number, y: number): Point => {
    const u = d.ucs.current;
    const z = constructionElevation(u, d.currentElevation);
    const a = worldPoint(u, pt(0, 0), z);
    const b = worldPoint(u, pt(x, y), z);
    return { x: b.x - a.x, y: b.y - a.y };
  };

  it("MOVE on a tilted UCS", async () => {
    const h = withViewport();
    h.drawing.setUcs(TILTED);
    h.drawing.setSelection([h.vp.id, h.line.id]);
    await drive(h, moveCommand, ["0,0", "10,10"]);
    expect(errors(h)).toEqual([]);
    const v = h.drawing.get(h.vp.id)!;
    expectOnSheet(v);
    const d = sheetDelta(h.drawing, 10, 10);
    near(centre(h), { x: 100 + d.x, y: 80 + d.y });
    // The control: the move did happen, and the LINE did leave the sheet's plane.
    expect(h.drawing.get(h.line.id)!.elevation).not.toBeUndefined();
  });

  it("COPY on a tilted UCS: the copy is on the sheet, where the cursor put it", async () => {
    const h = withViewport();
    h.drawing.setUcs(TILTED);
    h.drawing.setSelection([h.vp.id]);
    await drive(h, copyCommand, ["0,0", "10,10"]);
    const vs = viewports(h.layout);
    expect(vs).toHaveLength(2);
    const copy = vs.find((v) => v.id !== h.vp.id)!;
    expectOnSheet(copy);
    const d = sheetDelta(h.drawing, 10, 10);
    near(copy.center, { x: 100 + d.x, y: 80 + d.y });
  });

  it("3DMOVE straight up: the viewport stays where it is; the line beside it rises", async () => {
    const h = withViewport();
    h.drawing.setSelection([h.vp.id, h.line.id]);
    await drive(h, move3dCommand, ["0,0,0", "0,0,10"]);
    expect(errors(h)).toEqual([]);
    expectOnSheet(h.drawing.get(h.vp.id)!);
    near(centre(h), { x: 100, y: 80 });
    expect(h.drawing.get(h.line.id)!.elevation).toBe(10);
  });

  it("3DMOVE up and across: across only", async () => {
    const h = withViewport();
    h.drawing.setSelection([h.vp.id, h.line.id]);
    await drive(h, move3dCommand, ["0,0,0", "5,6,10"]);
    expectOnSheet(h.drawing.get(h.vp.id)!);
    near(centre(h), { x: 105, y: 86 });
  });

  it("ALIGN by one pair that lifts", async () => {
    const h = withViewport();
    h.drawing.setSelection([h.vp.id, h.line.id]);
    await drive(h, alignCommand, ["0,0,0", "5,6,10", ""]);
    expect(errors(h)).toEqual([]);
    expectOnSheet(h.drawing.get(h.vp.id)!);
    near(centre(h), { x: 105, y: 86 });
  });

  it("SCALE about a base point at ELEV 10", async () => {
    const h = withViewport();
    h.drawing.currentElevation = 10;
    h.drawing.setSelection([h.vp.id]);
    await drive(h, scaleCommand, ["0,0", "2"]);
    expect(errors(h)).toEqual([]);
    const v = h.drawing.get(h.vp.id) as ViewportEntity;
    expectOnSheet(v);
    near(v.center, { x: 200, y: 160 });
    expect(v.width).toBeCloseTo(240, 9);
  });

  it("SCALE on a tilted UCS", async () => {
    const h = withViewport();
    h.drawing.setUcs(TILTED);
    h.drawing.setSelection([h.vp.id]);
    // A base point off the UCS origin: on a tilted plane, that is off the sheet.
    await drive(h, scaleCommand, ["10,10", "2"]);
    expect(errors(h)).toEqual([]);
    expectOnSheet(h.drawing.get(h.vp.id)!);
  });

  describe("PASTE", () => {
    let held = "";
    afterEach(() => vi.unstubAllGlobals());
    const stub = () =>
      vi.stubGlobal("navigator", {
        clipboard: {
          writeText: (s: string) => ((held = s), Promise.resolve()),
          readText: () => Promise.resolve(held),
        },
      });

    for (const s of STATES) {
      it(`under ${s.name}`, async () => {
        stub();
        const h = withViewport();
        h.drawing.setSelection([h.vp.id]);
        await drive(h, copyClipCommand, []);
        h.drawing.clearSelection();
        s.set(h.drawing);
        await drive(h, pasteClipCommand, ["20,30"]);
        const vs = viewports(h.layout);
        expect(vs).toHaveLength(2);
        expectOnSheet(vs.find((v) => v.id !== h.vp.id)!);
      });
    }
  });
});

describe("⛔ MVIEW's rubber band is drawn where the window will land, on a tilted UCS", () => {
  /** The rectangles the ghost strokes, in PLAN (a camera at 1:1 with Y up). */
  function strokedRects(h: H): { minX: number; minY: number; maxX: number; maxY: number }[] {
    const rects: { minX: number; minY: number; maxX: number; maxY: number }[] = [];
    const canvas = new Proxy(
      {},
      {
        get: (_t, k) =>
          k === "strokeRect"
            ? (x: number, y: number, w: number, hh: number) =>
                rects.push({ minX: x, minY: -(y + hh), maxX: x + w, maxY: -y })
            : () => {},
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D;
    const colors = new Proxy({}, { get: () => "#000" }) as never;
    h.session.ghost.paint(canvas, { scale: 1, offsetX: 0, offsetY: 0 }, colors);
    return rects;
  }

  for (const [name, lines] of [
    ["two corners", ["10,20"]],
    ["2 ▸ an area", ["2", "Vertical", "10,20"]],
  ] as const) {
    it(name, async () => {
      const h = harness();
      h.drawing.setUcs(TILTED);
      const running = h.session.run(mviewCommand);
      for (const l of lines) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      // The cursor, where the 2D pane has it: in plan.
      const cursor = pt(130, 70);
      h.session.pointerMove(cursor);
      const [r, ...rest] = strokedRects(h);
      expect(rest).toHaveLength(0);
      const a = onPaper(h.drawing, 10, 20);
      near({ x: r!.minX, y: r!.minY }, { x: Math.min(a.x, cursor.x), y: Math.min(a.y, cursor.y) });
      near({ x: r!.maxX, y: r!.maxY }, { x: Math.max(a.x, cursor.x), y: Math.max(a.y, cursor.y) });
      h.session.cancel();
      await settle();
      await running;
    });
  }
});
