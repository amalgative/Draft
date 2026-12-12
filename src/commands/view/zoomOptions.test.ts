import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeLine, makeText, type ViewportEntity } from "../../engine/scene/entity";
import { defaultTextStyles } from "../../engine/scene/textStyle";
import { PAPER_SIZES, makeViewportFields } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { zoomAllBounds, zoomCommand } from "./zoom";
import { parseTimes } from "../coords";
import { bus, type ViewCommand } from "../../ipc/bus";
import { open2dPane, resetCurrentView } from "../../engine/render3d/currentView";
import { resetLanguageSource, setLanguageSource, t, tPlural } from "../../i18n/t";
import type { Bounds, CenterMagnification, Point } from "../../engine/viewport/camera";

/**
 * ZOOM's classic options, cards ZOOM-1 to ZOOM-4 (spec.md §2.2) — approved
 * 2026-10-02: the relative scale `nX`, All, Center and Object.
 *
 * MEASURED before these existed: `ZOOM`, `2x` answered *"Requires a numeric
 * value."*, and `A`, `C` and `OB` were not options at all.
 *
 * Driven headlessly, as `zoomWindow.test.ts` is: the command PUBLISHES what it
 * decided and the 2D pane applies it, so the assertions are on what the bus
 * carries. The pane's arithmetic is `engine/viewport/zoomCenter.test.ts`.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  const log: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => log.push({ text, kind }),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

const xline = (id: string, y: number) =>
  ({ id, type: "xline", at: pt(0, y), dir: pt(1, 0), layerId: "0", ...DEFAULT_APPEARANCE }) as never;

let by: number[] = [];
let fits: Bounds[] = [];
let centres: { centre: Point; mag: CenterMagnification }[] = [];
let zooms: number[] = [];
let windows: Bounds[] = [];
let commands: ViewCommand[] = [];
let offs: (() => void)[] = [];
let close2d = () => {};

/** Every way ZOOM can move the view, so "nothing happened" is asserted whole. */
const nothingEmitted = () => {
  expect(by).toEqual([]);
  expect(fits).toEqual([]);
  expect(centres).toEqual([]);
  expect(zooms).toEqual([]);
  expect(windows).toEqual([]);
  expect(commands).toEqual([]);
};

beforeEach(() => {
  resetCurrentView();
  by = [];
  fits = [];
  centres = [];
  zooms = [];
  windows = [];
  commands = [];
  offs = [
    bus.on("view:zoomBy", (n) => by.push(n)),
    bus.on("view:fitBounds", (b) => fits.push(b)),
    bus.on("view:zoomCenter", (c) => centres.push(c)),
    bus.on("view:setZoom", (s) => zooms.push(s)),
    bus.on("view:zoomWindow", (b) => windows.push(b)),
    bus.on("view:command", (c) => commands.push(c)),
  ];
  close2d = open2dPane("d1");
});
afterEach(() => {
  offs.forEach((f) => f());
  close2d();
  resetLanguageSource();
});

describe("the bracket list", () => {
  it("offers All, Center and Object beside the options that were there", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain("[All/Center/Extents/In/Out/Previous/Window/Object]");
    session.cancel();
    await running;
  });

  it("⛔ `O` is Object, as in other CAD programs (decided 2026-10-02), and `OU` is still Out", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["O"]);
    nothingEmitted();
    expect(session.prompt).toContain(t("zoom.prompt.selectObjects"));
    session.cancel();
    await running;

    const second = harness();
    const again = second.session.run(zoomCommand);
    await drive(second.session, ["OU"]);
    await again;
    expect(commands).toEqual(["zoomOut"]);
  });
});

describe("ZOOM-1: nX, relative to the current view", () => {
  it("`2x` doubles the current magnification, and `0.5X` halves it", async () => {
    for (const [typed, factor] of [
      ["2x", 2],
      ["0.5X", 0.5],
      [" 3 x ", 3],
      [".25x", 0.25],
    ] as const) {
      by = [];
      const { session } = harness();
      const running = session.run(zoomCommand);
      await drive(session, [typed]);
      await running;
      expect(by, typed).toEqual([factor]);
    }
    // A relative scale is NOT the absolute one.
    expect(zooms).toEqual([]);
  });

  it("a bare number is still the ABSOLUTE scale — `nX` did not take that away", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["2"]);
    await running;
    expect(zooms).toEqual([2]);
    expect(by).toEqual([]);
  });

  it("⛔ a zero or negative factor is refused with the scale factor's own sentence", async () => {
    for (const typed of ["0x", "-2x"]) {
      const { session, log } = harness();
      const running = session.run(zoomCommand);
      await drive(session, [typed]);
      await running;
      nothingEmitted();
      expect(log[log.length - 1]).toEqual({ text: t("zoom.validate.positive"), kind: "error" });
    }
  });

  it("⚠ `2xp` is NOT `2x` — nXP is a different option and stays refused", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["2xp"]);
    nothingEmitted();
    session.cancel();
    await running;
  });

  it("parses only a plain number before the X", () => {
    expect(parseTimes("2x")).toBe(2);
    expect(parseTimes("1.5X")).toBe(1.5);
    expect(parseTimes("-2x")).toBe(-2);
    expect(parseTimes("1e2x")).toBe(100);
    for (const no of ["x", "2", "2xp", "2'x", "1/2x", "2,3x", "two x", ""]) {
      expect(parseTimes(no), no).toBeNull();
    }
  });

  it("⚠ only a prompt that ASKS for a factor takes one — every other value prompt still refuses `2x`", async () => {
    const { drawing, log } = harness();
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text, kind) => log.push({ text, kind }),
    });
    const got: unknown[] = [];
    const running = session.run({
      id: "test.plainValue",
      title: "Plain value",
      aliases: ["plainvalue"],
      async run(ctx) {
        got.push(await ctx.getValue({ prompt: "Enter a value" }));
      },
    });
    await drive(session, ["2x"]);
    expect(got).toEqual([]);
    expect(log[log.length - 1]).toEqual({ text: t("session.validate.needValue"), kind: "error" });
    session.cancel();
    await running;
  });
});

describe("ZOOM-2: All, the extents plus the drawing's LIMITS", () => {
  it("with no limits set, All frames exactly what Extents would", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    expect(fits).toEqual([drawing.extents()]);
    expect(fits).toEqual([{ minX: 2, minY: 3, maxX: 12, maxY: 9 }]);
  });

  it("the LIMITS rectangle widens the box beyond the geometry — and the geometry beyond it", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(80, 9), "0"));
    drawing.gridLimits = { minX: 0, minY: 0, maxX: 60, maxY: 40, on: true };
    const running = session.run(zoomCommand);
    await drive(session, ["all"]);
    await running;
    // Left and bottom and top from the limits; right from the line past them.
    expect(fits).toEqual([{ minX: 0, minY: 0, maxX: 80, maxY: 40 }]);
  });

  it("⚠ LIMITS OFF still counts — OFF stops confining the grid and keeps the site", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.gridLimits = { minX: -10, minY: -5, maxX: 60, maxY: 40, on: false };
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    expect(fits).toEqual([{ minX: -10, minY: -5, maxX: 60, maxY: 40 }]);
  });

  it("an EMPTY drawing with limits frames the limits", async () => {
    const { drawing, session } = harness();
    drawing.gridLimits = { minX: 0, minY: 0, maxX: 60, maxY: 40, on: true };
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    expect(fits).toEqual([{ minX: 0, minY: 0, maxX: 60, maxY: 40 }]);
  });

  it("⛔ nothing at all — no geometry and no limits — is refused, and the view is left alone", async () => {
    const { session, log } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    nothingEmitted();
    expect(log[log.length - 1]!.text).toBe(t("zoom.refuse.empty"));
  });

  it("⛔ a drawing whose objects are all left out is NOT called empty", async () => {
    const { drawing, session, log } = harness();
    drawing.setLayers([...defaultLayers(), { ...defaultLayers()[0]!, id: "F", name: "F", frozen: true }]);
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "F"));
    drawing.add(xline("x", 4));
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    nothingEmitted();
    expect(log[log.length - 1]!.text).toBe(t("zoom.refuse.allNoExtent"));
  });

  it("reports the objects it had to leave out, as Extents does", async () => {
    const { drawing, session, log } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.add(makeLine("far", pt(0, 0), pt(0, 5.2e173), "0"));
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    expect(fits).toEqual([{ minX: 2, minY: 3, maxX: 12, maxY: 9 }]);
    expect(log.map((l) => l.text)).toContain(tPlural("view.note.implausibleCoords", 1));
  });

  it("⚠ on a SHEET the model's limits are not paper coordinates: All is the sheet's extents", async () => {
    const { drawing, session } = harness();
    drawing.gridLimits = { minX: -500, minY: -500, maxX: 5000, maxY: 4000, on: true };
    const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(layout.id);
    const running = session.run(zoomCommand);
    await drive(session, ["A"]);
    await running;
    expect(fits).toEqual([drawing.extents()]);
    expect(fits[0]).toEqual({ minX: 0, minY: 0, maxX: layout.paper.width, maxY: layout.paper.height });
  });

  it("⚠ through an ACTIVATED viewport the edit space is the model, so the limits join", () => {
    const { drawing } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.gridLimits = { minX: 0, minY: 0, maxX: 60, maxY: 40, on: true };
    const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(layout.id);
    const v: ViewportEntity = {
      id: drawing.nextId(),
      layerId: drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(10, 8), 10, 6, { target: pt(0, 0), scale: 1 / 48 }),
    };
    drawing.add(v);
    // The control: on the sheet itself, the limits do not join.
    expect(zoomAllBounds(drawing)).toEqual(drawing.extents());
    drawing.activateViewport(v.id);
    expect(zoomAllBounds(drawing)).toEqual({ minX: 0, minY: 0, maxX: 60, maxY: 40 });
  });
});

describe("ZOOM-3: Center, a centre point and then a height or a magnification", () => {
  it("a typed centre and a bare number: the number is a HEIGHT", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["C"]);
    expect(session.prompt).toBe(`${t("zoom.prompt.center")}: `);
    await drive(session, ["10,20"]);
    expect(session.prompt).toBe(`${t("zoom.prompt.magnificationOrHeight")}: `);
    await drive(session, ["50"]);
    await running;
    expect(centres).toEqual([{ centre: { x: 10, y: 20 }, mag: { height: 50 } }]);
    // A height is not the absolute scale a bare number is at the first prompt.
    expect(zooms).toEqual([]);
  });

  it("a PICKED centre and `2x`: a magnification on the current view", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["center"]);
    expect(session.pickIsAnswer).toBe(true);
    session.pointerPick({ x: -4, y: 7 }, null);
    await drive(session, ["2x"]);
    await running;
    expect(centres).toEqual([{ centre: { x: -4, y: 7 }, mag: { factor: 2 } }]);
  });

  it("⛔ a zero height and a non-positive factor are refused, and the view is left alone", async () => {
    for (const [answer, key] of [
      ["0", "zoom.validate.heightPositive"],
      ["-3", "zoom.validate.heightPositive"],
      ["0x", "zoom.validate.positive"],
      ["-1x", "zoom.validate.positive"],
    ] as const) {
      const { session, log } = harness();
      const running = session.run(zoomCommand);
      await drive(session, ["C", "1,1", answer]);
      await running;
      nothingEmitted();
      expect(log[log.length - 1], answer).toEqual({ text: t(key), kind: "error" });
    }
  });

  it("⚠⚠ French: the prompts are French, and `C` and `2x` are still what the parser reads", async () => {
    setLanguageSource(() => "fr-FR");
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain("[All/Center/Extents/In/Out/Previous/Window/Object]");
    await drive(session, ["C"]);
    expect(session.prompt).toContain(t("zoom.prompt.center"));
    expect(t("zoom.prompt.center")).not.toBe("Specify center point");
    await drive(session, ["3,4", "2x"]);
    await running;
    expect(centres).toEqual([{ centre: { x: 3, y: 4 }, mag: { factor: 2 } }]);
  });
});

describe("ZOOM-4: Object, the selected objects' extents", () => {
  it("frames what is ALREADY selected, without asking", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.add(makeLine("b", pt(-5, 1), pt(4, 2), "0"));
    drawing.add(makeLine("c", pt(100, 100), pt(200, 200), "0"));
    drawing.setSelection(["a", "b"]);
    const running = session.run(zoomCommand);
    await drive(session, ["OB"]);
    await running;
    // `c` is in the drawing and NOT in the box — the selection, not the extents.
    expect(fits).toEqual([{ minX: -5, minY: 1, maxX: 12, maxY: 9 }]);
  });

  it("asks for objects when nothing is selected, and frames what was chosen", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    const running = session.run(zoomCommand);
    await drive(session, ["object"]);
    expect(session.prompt).toContain(t("zoom.prompt.selectObjects"));
    await drive(session, ["ALL", ""]);
    await running;
    expect(fits).toEqual([{ minX: 2, minY: 3, maxX: 12, maxY: 9 }]);
  });

  it("a construction line is left out — its box is the whole plane — and SILENTLY", async () => {
    const { drawing, session, log } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.add(xline("x", 50));
    drawing.setSelection(["a", "x"]);
    const running = session.run(zoomCommand);
    await drive(session, ["OB"]);
    await running;
    expect(fits).toEqual([{ minX: 2, minY: 3, maxX: 12, maxY: 9 }]);
    // ⚠ `usableBounds` alone would ALSO leave it out of the box — and count it
    // as a misread coordinate, telling the drafter a construction line is
    // corrupt. Extents' `implausible()` skips xlines for the same reason.
    // (A mutation removing the xline skip survived until this line existed.)
    expect(log.map((l) => l.text)).not.toContain(tPlural("view.note.implausibleCoords", 1));
  });

  it("reports a selected object whose coordinates are implausible, as Extents does", async () => {
    const { drawing, session, log } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.add(makeLine("far", pt(0, 0), pt(0, 5.2e173), "0"));
    drawing.setSelection(["a", "far"]);
    const running = session.run(zoomCommand);
    await drive(session, ["OB"]);
    await running;
    expect(fits).toEqual([{ minX: 2, minY: 3, maxX: 12, maxY: 9 }]);
    expect(log.map((l) => l.text)).toContain(tPlural("view.note.implausibleCoords", 1));
  });

  it("⛔ a selection with NO extent is refused in words, and the view is left alone", async () => {
    const { drawing, session, log } = harness();
    drawing.add(xline("x", 50));
    drawing.setSelection(["x"]);
    const running = session.run(zoomCommand);
    await drive(session, ["OB"]);
    await running;
    nothingEmitted();
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.objectNoExtent"), kind: "error" });
  });
});

describe("⛔ every new option is refused in a 3D pane, before anything is asked", () => {
  it("All, Center, Object and nX alike: the prompt offering them is never reached", async () => {
    // ⚠ One refusal covers all four BECAUSE it comes before the prompt — so
    // what is asserted is that no prompt was put up at all. (Typing an answer
    // afterwards would prove nothing: with no prompt, `A` and `C` are ARC and
    // CIRCLE.)
    close2d();
    const { drawing, session, log } = harness();
    drawing.add(makeLine("a", pt(2, 3), pt(12, 9), "0"));
    drawing.setSelection(["a"]);
    expect(await session.run(zoomCommand)).toBe("unavailable");
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.no2dPane"), kind: "error" });
    expect(log.some((l) => l.text.includes(t("zoom.prompt.cornerOrScale")))).toBe(false);
    expect(session.pendingKind).toBeNull();
    nothingEmitted();
  });
});

/**
 * ⛔ The PM's repro, driven (2026-10-07): `ABC` overflowing a narrow box was cut
 * off by ZOOM E, which framed the BOX. Both ZOOM doors that frame by an extent
 * must frame the glyphs — and in the text's own style, which `entityBounds`
 * cannot see (ZOOM Object asked it directly until this).
 */
describe("ZOOM frames a text by what it DRAWS", () => {
  // Helvetica's A + B + C, 667 + 667 + 722 per 1000 em, at a width factor of 2.
  const WIDE_ABC = 2 * 2.056 * 10;

  function wideText(drawing: Drawing) {
    drawing.addTextStyle({ ...defaultTextStyles()[0], id: "WIDE", name: "WIDE", widthFactor: 2 });
    drawing.add(makeText("t", pt(0, 0), "ABC", 10, "0", { wrapWidth: 8, styleId: "WIDE" }));
  }

  it("Extents (which the pane reads as `drawing.extents()`) and All (which frames the same box here)", async () => {
    const { drawing, session } = harness();
    wideText(drawing);
    const extents = session.run(zoomCommand);
    await drive(session, ["E"]);
    await extents;
    expect(commands).toEqual(["extents"]);
    expect(drawing.extents()!.maxX).toBeGreaterThanOrEqual(WIDE_ABC - 1e-9);

    const all = session.run(zoomCommand);
    await drive(session, ["A"]);
    await all;
    expect(fits).toEqual([drawing.extents()]);
  });

  it("Object", async () => {
    const { drawing, session } = harness();
    wideText(drawing);
    drawing.setSelection(["t"]);
    const running = session.run(zoomCommand);
    await drive(session, ["OB"]);
    await running;
    expect(fits).toHaveLength(1);
    expect(fits[0].maxX).toBeGreaterThanOrEqual(WIDE_ABC - 1e-9);
  });
});
