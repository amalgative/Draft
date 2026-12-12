import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { makeViewportFields, PAPER_SIZES } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { pageSetupCommand, resizeSheet } from "./pageSetupCommand";
import { historyFor } from "../../engine/commands/historyFor";
import { SetLayoutPlotStyleCommand } from "../../engine/commands/layoutCommands";

/**
 * PAGESETUP — §9's page setup, closing half of §14's gap 4.
 *
 * ⚠ **`Layout.paper` was a ONE-WAY DOOR**: written at `LAYOUT New` and mutated
 * nowhere, though it is saved, round-tripped, and read by the renderer and the
 * plotter. Changing sheet size meant deleting the layout and rebuilding it, and
 * portrait was unreachable altogether because every preset is stored landscape.
 *
 * The claims worth testing are the ones a second implementation would get
 * differently: that orientation is DERIVED rather than stored, that the sheet's
 * geometry does not move, and that what falls off the page is reported.
 */

function harness(paperKey = "ARCH-D") {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  const layout = drawing.addLayout("Sheet1", PAPER_SIZES[paperKey].size);
  drawing.setActiveSpace(layout.id);
  return { drawing, session, log, layout };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, script: string[]) {
  const running = session.run(pageSetupCommand);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

describe("PAGESETUP changes the sheet size", () => {
  it("resizes a layout that could not be resized at all before", async () => {
    const { drawing, session, layout } = harness("ARCH-D");
    expect(layout.paper).toEqual(PAPER_SIZES["ARCH-D"].size);
    await run(session, ["ARCH-C", "Landscape"]);
    expect(drawing.layout(layout.id)!.paper).toEqual({ width: 24, height: 18 });
  });

  it("keeps the CURRENT size when Enter is pressed, rather than defaulting to ARCH-D", async () => {
    // ⚠ `LAYOUT New` defaults its size prompt to ARCH-D. Doing that here would
    // make the commonest edit — turn this sheet portrait — silently resize it,
    // which is a change nobody asked for hidden inside one they did.
    const { drawing, session, layout } = harness("ANSI-A");
    await run(session, ["", ""]);
    expect(drawing.layout(layout.id)!.paper).toEqual(PAPER_SIZES["ANSI-A"].size);
  });
});

describe("orientation is DERIVED, never stored", () => {
  it("turns a sheet PORTRAIT by ordering its two numbers", async () => {
    // ⚠ The whole design: a paper size IS a width and a height. A separate flag
    // could disagree with them — "landscape" on a sheet 210 wide by 297 tall —
    // and every consumer would have to decide which to believe.
    const { drawing, session, layout } = harness("ARCH-D");
    await run(session, ["", "Portrait"]);
    const paper = drawing.layout(layout.id)!.paper;
    expect(paper).toEqual({ width: 24, height: 36 });
    // The same sheet, not a different one: the dimensions are the ARCH-D pair.
    expect([paper.width, paper.height].sort((a, b) => a - b)).toEqual([24, 36]);
  });

  it("turns it back LANDSCAPE, returning the exact original", async () => {
    const { drawing, session, layout } = harness("ARCH-D");
    await run(session, ["", "Portrait"]);
    await run(session, ["", "Landscape"]);
    expect(drawing.layout(layout.id)!.paper).toEqual(PAPER_SIZES["ARCH-D"].size);
  });

  it("takes Portrait as a KEYWORD at the size prompt, turning the sheet it has", async () => {
    // The commonest thing anyone wants here, and why they are keywords rather
    // than a second question nobody can skip.
    const { drawing, session, layout } = harness("ISO_A3");
    await run(session, ["Portrait"]);
    expect(drawing.layout(layout.id)!.paper).toEqual({ width: 297, height: 420 });
  });

  it("changes SIZE and ORIENTATION together", async () => {
    // ⚠ Two axes, and a fixture that moved only one could not tell "the new
    // size, turned" from "the new size" or from "the old size, turned".
    const { drawing, session, layout } = harness("ARCH-D");
    await run(session, ["ISO_A4", "Portrait"]);
    /**
     * ⛔⛔ **THIS EXPECTED `{ 210, 297 }` — THE RAW MILLIMETRES — AND SO PINNED
     * THE DEFECT.** The harness drawing is in INCHES, and `PAPER_SIZES` holds
     * ISO sizes in millimetres, so choosing A4 here used to make a sheet 210
     * INCHES wide. The test asserted that and passed.
     *
     * ⚠ The expectation is written as `210 / 25.4` rather than as the decimal,
     * and rather than by calling `paperSizeIn` — a restatement of the
     * conversion by hand is an independent check; calling the converter would
     * only prove the code agrees with itself.
     */
    const paper = drawing.layout(layout.id)!.paper;
    expect(paper.width, "A4's 210 mm, in the drawing's inches").toBeCloseTo(210 / 25.4, 9);
    expect(paper.height, "A4's 297 mm, in the drawing's inches").toBeCloseTo(297 / 25.4, 9);
  });

  it("reports the orientation it DERIVES rather than one it stores", async () => {
    const { session, log } = harness("ARCH-D");
    await run(session, ["", "Portrait"]);
    // ⚠ The NAME is asserted as well as the numbers. Without it a mutation
    // matching presets only one way round survived: a turned ARCH-D is still an
    // ARCH-D sheet, and reporting a bare "24 × 36" would make a drafter think
    // their standard size had become a custom one.
    expect(log.join("\n")).toMatch(/now ARCH-D .*24.*36.*\(portrait\)/);
  });

  it("says so rather than pretending, when nothing would change", async () => {
    // ⚠ A drafter who asked for a change and got none must be told it was
    // already so, or they will assume the command failed.
    const { session, log } = harness("ARCH-D");
    await run(session, ["ARCH-D", "Landscape"]);
    expect(log.join("\n")).toMatch(/Already .*nothing changed/i);
  });
});

describe("the sheet's geometry does not move", () => {
  it("leaves a title block exactly where it was drawn", async () => {
    // §9's decision: rescaling or shifting geometry to follow the new edge is a
    // modification the drafter did not ask for, applied to entities they drew.
    const { session, layout } = harness("ARCH-D");
    const border = makeLine("b", pt(1, 1), pt(35, 23), "0");
    layout.space.put(border);
    await run(session, ["ARCH-A", "Landscape"]);
    const after = layout.space.get("b");
    expect(after).toMatchObject({ a: { x: 1, y: 1 }, b: { x: 35, y: 23 } });
  });

  it("REPORTS what a smaller sheet leaves off the page", async () => {
    // ⚠ §13.1a already crops at the paper edge, so a smaller sheet needs no new
    // rule — it needs the command to SAY what is now off it, because a title
    // block vanishing off a shrunken sheet otherwise reads as data loss.
    const { session, log, layout } = harness("ARCH-D");
    layout.space.put(makeLine("b", pt(1, 1), pt(35, 23), "0"));
    await run(session, ["ARCH-A", "Landscape"]);
    expect(log.join("\n")).toMatch(/1 object now falls outside the paper/);
  });

  it("says NOTHING about spill when everything still fits", async () => {
    // The vacuity guard: without it the message above could be unconditional.
    const { session, log, layout } = harness("ARCH-A");
    layout.space.put(makeLine("b", pt(1, 1), pt(5, 5), "0"));
    await run(session, ["ARCH-D", "Landscape"]);
    expect(log.join("\n")).not.toMatch(/outside the paper/);
  });

  it("counts a VIEWPORT separately, because that sheet plots BLANK", async () => {
    // ⚠ A window off the page is worth more than a count: an ordinary object
    // outside the border is often deliberate scratch work, and a viewport
    // outside it is a drawing nobody will see.
    const { session, log, layout } = harness("ARCH-D");
    const vp: ViewportEntity = {
      id: "v",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(30, 20), 8, 6, { target: pt(0, 0), scale: 1 }),
    };
    layout.space.put(vp);
    layout.space.put(makeLine("b", pt(1, 1), pt(35, 23), "0"));
    await run(session, ["ARCH-A", "Landscape"]);
    const said = log.join("\n");
    expect(said).toMatch(/1 viewport now falls outside the paper and would plot blank/);
    expect(said).toMatch(/1 object now falls outside the paper/);
  });

  it("counts something off the top, where NO edge but the height has moved", async () => {
    // ⚠ A mutation deleting the height half of the bounds test survived, because
    // every other fixture here spills in BOTH axes at once — a line running to
    // (35, 23) is past ARCH-A's width and its height together, so either half of
    // the check alone gives the same answer. This one is well inside the width
    // and only past the height. **"Only one of two similar axes tested" for the
    // fourth time in this project**, and the shape to watch for is a fixture
    // that violates two conditions when the claim is about one.
    const { session, log, layout } = harness("ARCH-D");
    layout.space.put(makeLine("b", pt(1, 1), pt(2, 30), "0"));
    // ARCH-C is 24 × 18: the line is well within 24 wide and far past 18 tall.
    await run(session, ["ARCH-C", "Landscape"]);
    expect(log.join("\n")).toMatch(/1 object now falls outside the paper/);
  });

  it("counts something off the LOWER-LEFT too, not only past the width", async () => {
    // ⚠ A sheet's origin is its lower-left corner, so a negative coordinate is
    // off the page just as surely as one past the width — and a check written
    // only against width and height misses half the plane.
    const { session, log, layout } = harness("ARCH-D");
    layout.space.put(makeLine("b", pt(-5, -5), pt(-1, -1), "0"));
    await run(session, ["ARCH-C", "Landscape"]);
    expect(log.join("\n")).toMatch(/1 object now falls outside the paper/);
  });
});

describe("setLayoutPaper copies what it is given", () => {
  it("⚠ does not alias the caller's object", async () => {
    // The presets in `PAPER_SIZES` are shared module constants, so a layout
    // holding one BY REFERENCE would let any later write to `layout.paper.width`
    // resize every sheet that ever used that preset — and the drawing that broke
    // would not be the one that was edited. `addLayout` copies for the same
    // reason; this is the second door into the same field.
    const drawing = new Drawing("d1", "D");
    const layout = drawing.addLayout("S", PAPER_SIZES["ARCH-D"].size);
    const mine = { width: 10, height: 20 };
    drawing.setLayoutPaper(layout.id, mine);
    mine.width = 999;
    expect(drawing.layout(layout.id)!.paper).toEqual({ width: 10, height: 20 });
  });
});

describe("PAGESETUP repaints and marks the drawing modified", () => {
  it("⚠ NOTIFIES, so the sheet is redrawn at its new size", async () => {
    // The renderer draws the paper from this field and the file records it, so a
    // write that did not notify would leave the sheet drawn at its old size and
    // the drawing looking unmodified — the shape §2.3's isometric grid shipped
    // with, and the reason `setLayoutPaper` is a method rather than an
    // assignment a caller can make for itself.
    const { drawing, session } = harness("ARCH-D");
    let notified = 0;
    drawing.subscribe(() => notified++);
    drawing.markSaved();
    expect(drawing.modified).toBe(false);

    await run(session, ["ARCH-C", "Landscape"]);
    expect(notified).toBeGreaterThan(0);
    expect(drawing.modified).toBe(true);
  });
});

describe("⚠⚠ a re-sized sheet can be put back", () => {
  it("PAGESETUP goes through the history engine, so U undoes it", async () => {
    /**
     * ⚠⚠ **It did not, and `SetLayoutPaperCommand` had existed all along** —
     * fully written, `versionDelta` and all, constructed by nothing but its own
     * test. PAGESETUP called `drawing.setLayoutPaper` straight, so measured on
     * 2026-08-12: ARCH-D → ARCH-A, press U, **still ARCH-A**. The change was
     * invisible to §18's version log too, so a collaborator never learned the
     * sheet had been re-sized.
     *
     * `spaces.ts` says a layout "was the one table in the application whose
     * commands lived outside undo". This was the piece of that which never got
     * moved, and it is now the route the plot dialog's page setups take as well.
     */
    const h = harness();
    const layout = h.layout;
    expect(layout.paper.width).toBe(36);

    resizeSheet(h.drawing, layout, PAPER_SIZES["ARCH-A"].size);
    expect(h.drawing.layout(layout.id)!.paper.width).toBe(12);

    historyFor(h.drawing).undo();
    expect(
      h.drawing.layout(layout.id)!.paper.width,
      "the sheet was re-sized outside undo — U cannot put it back",
    ).toBe(36);
  });

  it("says what the new size left off the page, and moves nothing", () => {
    // The warning is the whole reason a shrink is allowed at all: §13.1a crops
    // at the paper edge, so a title block vanishing off a smaller sheet reads
    // as data loss unless something says otherwise.
    const h = harness();
    const layout = h.layout;
    h.drawing.add(makeLine(h.drawing.nextId(), pt(20, 2), pt(30, 4), h.drawing.activeLayer));
    const before = [...layout.space.all()].length;

    const said = resizeSheet(h.drawing, layout, PAPER_SIZES["ARCH-A"].size);
    expect(said.map((s) => s.text).join(" ")).toMatch(/will not plot/);
    expect([...h.drawing.layout(layout.id)!.space.all()].length, "something was moved").toBe(before);
  });
});

describe("⚠⚠ a plot style table can be taken back off", () => {
  it("PLOTSTYLE goes through the history engine, so U undoes it", () => {
    /**
     * ⚠⚠ **It did not, and it was about to gain a second caller.** `PLOTSTYLE`
     * assigned `layout.plotStyleTable` straight, so U could not take a table
     * off a sheet and §18's log never learned one had gone on — and a plot
     * style table changes every colour and weight that reaches the paper.
     * Found the same way `PAGESETUP`'s re-size was: by the plot dialog being
     * about to do the same thing by the same route.
     */
    const h = harness();
    const layout = h.layout;
    h.drawing.addPlotStyleTable({ name: "Issue", styles: [] });

    historyFor(h.drawing).execute(new SetLayoutPlotStyleCommand(h.drawing, layout.id, "Issue"));
    expect(h.drawing.layout(layout.id)!.plotStyleTable).toBe("Issue");

    historyFor(h.drawing).undo();
    expect(
      h.drawing.layout(layout.id)!.plotStyleTable,
      "the table was attached outside undo — U cannot take it off",
    ).toBeUndefined();
  });

  it("⚠ taking one OFF is a change like any other, and undoes to the table", () => {
    // The `undefined` case is the one an implementation forgets: "no table" is
    // a value, not the absence of an edit.
    const h = harness();
    const layout = h.layout;
    h.drawing.addPlotStyleTable({ name: "Issue", styles: [] });
    h.drawing.setLayoutPlotStyle(layout.id, "Issue");

    historyFor(h.drawing).execute(new SetLayoutPlotStyleCommand(h.drawing, layout.id, undefined));
    expect(h.drawing.layout(layout.id)!.plotStyleTable).toBeUndefined();
    historyFor(h.drawing).undo();
    expect(h.drawing.layout(layout.id)!.plotStyleTable).toBe("Issue");
  });
});
