/**
 * Publishing (spec.md §12.5) — **Phase 3, slice 4. The last step of the phase.**
 *
 * ⚠ **These tests are about what publishing SAYS, not what the PDF looks like.** Draft's
 * plotter has its own tests for the bytes; what is new here is Build's two reports, and both
 * of them are refusals-that-aren't: publishing an unfinished set is allowed, and being told
 * about it is not optional.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { syncEmitted } from "../element/sync";
import type { Issue } from "../element/issue";
import { makeSheet, type Titleblock } from "./sheet";
import { makeView } from "./view";
import { composeSheetLayout, publishSheet } from "./publish";

let model: ElementModel;
let minter: IdMinter;
let drawing: Drawing;
let ground: string;

const project = {
  name: "Riverside House",
  number: "2401",
  clientName: "A Client",
  issueDate: "2026-07-30",
  drawnBy: "LR",
  checkedBy: "LR",
};

function sheetWithView(): { sheetId: string; viewId: string } {
  const view = makeView(minter.next(), "Ground Floor Plan", "plan", ground);
  view.scale = 50;
  model.addView(view);
  const tb: Titleblock = {
    id: minter.next(),
    name: "A1",
    size: "A1",
    fields: ["sheetNumber", "sheetName", "projectName", "clientName", "scale"],
  };
  model.addTitleblock(tb);
  const sheet = makeSheet(minter.next(), "A-101", "Ground Floor Plan");
  sheet.titleblockId = tb.id;
  sheet.viewports = [{ id: minter.next(), viewId: view.id, at: { x: 400, y: 350 }, showTitle: true }];
  model.addSheet(sheet);
  return { sheetId: sheet.id, viewId: view.id };
}

beforeEach(() => {
  minter = new IdMinter("pub");
  model = new ElementModel(minter);
  Object.assign(model.project, project);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
  drawing = new Drawing("d1", "Test");
});

describe("§12.5 — publishing produces a PDF at true paper size", () => {
  it("plots a sheet", async () => {
    const { sheetId } = sheetWithView();
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, []);
    expect(result.refusal).toBeNull();
    expect(result.pdf).not.toBeNull();
    // A PDF, not an empty buffer or a stub.
    expect(new TextDecoder().decode(result.pdf!.slice(0, 5))).toBe("%PDF-");
  });

  it("⚠ scales the viewport to PAPER-PER-MODEL, the inverse of §12.1's denominator", () => {
    // The classic way a sheet plots at 10,000:1 and looks empty. 1:50 must reach Draft's
    // plotter as 0.02, never as 50 — read off the COMPOSED layout, not recomputed here, or
    // the test would pass against an inverted source.
    const { sheetId, viewId } = sheetWithView();
    model.view(viewId)!.scale = 50;
    const { layout } = composeSheetLayout(model, model.sheet(sheetId)!);
    const vp = [...layout.space.all()].find((e) => e.type === "viewport") as { scale: number };
    expect(vp.scale).toBeCloseTo(0.02, 9);

    // …and it tracks the view, rather than being fixed at composition time.
    model.view(viewId)!.scale = 100;
    const again = composeSheetLayout(model, model.sheet(sheetId)!);
    const vp2 = [...again.layout.space.all()].find((e) => e.type === "viewport") as { scale: number };
    expect(vp2.scale).toBeCloseTo(0.01, 9);
  });

  it("⚠ actually PUTS THE MODEL ON THE PAGE", async () => {
    // ⚠ The failure this exists for: every assertion above can pass against a sheet that plots
    // a correct, beautifully framed, EMPTY viewport. A wrong target, a viewport off the paper
    // or a window of zero size all look identical to "no geometry", and all of them produce a
    // valid PDF. So: plot the same sheet with and without a wall, and require the bytes to
    // differ. It is a crude assertion and it is the only one that catches this.
    const { sheetId } = sheetWithView();
    const empty = await publishSheet(drawing, model, model.sheet(sheetId)!, []);

    drawing.add(
      makeLine("w:line", { x: 0, y: 0 }, { x: 6000, y: 0 }, "0"),
    );
    const withWall = await publishSheet(drawing, model, model.sheet(sheetId)!, []);

    expect(withWall.pdf!.length).toBeGreaterThan(empty.pdf!.length);
  });

  it("⚠ LOCKS the viewport it composes (§9)", () => {
    // An accidental scroll cannot destroy an established scale, and a published sheet is
    // exactly where that matters.
    const { sheetId } = sheetWithView();
    const { layout } = composeSheetLayout(model, model.sheet(sheetId)!);
    const vp = [...layout.space.all()].find((e) => e.type === "viewport") as { locked: boolean };
    expect(vp.locked).toBe(true);
  });
});

describe("⚠ §12.5 — open Errors are REPORTED, and publishing does NOT refuse", () => {
  const anError: Issue[] = [
    {
      kind: "unsolvableJoin",
      subject: "w1",
      message: "Two walls meet at a corner their layers cannot resolve",
    },
  ];

  it("reports the count and still returns the PDF", async () => {
    const { sheetId } = sheetWithView();
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, anError);
    // ⚠ BOTH halves matter, and the second is the one that is easy to get wrong. §7.1: "a set
    // issued with a known unsolved join is a decision someone can make; one issued without
    // being told is not." A tool that refused here would be replaced by one that never checks.
    expect(result.errorReport).toContain("1");
    expect(result.pdf).not.toBeNull();
    expect(result.refusal).toBeNull();
  });

  it("says nothing when there is nothing to say", async () => {
    const { sheetId } = sheetWithView();
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, []);
    expect(result.errorReport).toBeNull();
  });

  it("⚠ a MUTED error is reported AS MUTED, not as nothing (§0.6, B17)", async () => {
    // ⚠ The distinction publishing turns on: a mute says "I know, and I accept it", which is
    // not the same as nothing being wrong. §0.6's register "cannot be emptied by hand", so the
    // report still says `1 muted` where a naive filter would have said nothing at all — and a
    // set issued with an accepted-and-recorded join is exactly the decision §7.1 allows.
    const { sheetId } = sheetWithView();
    model.addMute({ kind: "unsolvableJoin", subject: "w1", note: "Detailed by hand on A-501" });
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, anError);
    expect(result.errorReport).toContain("muted");
    expect(result.errorReport).not.toContain("open error");
    expect(result.pdf).not.toBeNull();

    // The mute is authored state and survives publishing (B17) — removing it reports again,
    // so publishing destroyed nothing.
    model.removeMute({ kind: "unsolvableJoin", subject: "w1" });
    const again = await publishSheet(drawing, model, model.sheet(sheetId)!, anError);
    expect(again.errorReport).toContain("1 open error");
  });
});

describe("⚠ invariant 10 — anything that could not be represented is reported with a count", () => {
  it("⚠ raises §1.8's OWN kind for a titleblock field with nothing behind it", async () => {
    // ⚠ `missingProjectField` — an **Error**, declared at Phase 1 and raised by nothing until
    // publishing existed. NOT a `lossyExport`: nothing was lost crossing to PDF, something was
    // never there, and the two want different answers from the person reading the panel.
    const { sheetId } = sheetWithView();
    model.project.clientName = "";
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, []);
    expect(result.issues.map((i) => i.kind)).toContain("missingProjectField");
    expect(result.issues.find((i) => i.kind === "missingProjectField")!.message).toContain(
      "clientName",
    );
    // ⚠ And because it is an Error, §12.5's report counts it — publishing a sheet whose
    // titleblock is half-blank says so, and still plots.
    expect(result.errorReport).toContain("1 open error");
    expect(result.pdf).not.toBeNull();
  });

  it("reports a viewport pointing at a deleted view rather than plotting a blank frame", async () => {
    const { sheetId, viewId } = sheetWithView();
    model.deleteView(viewId);
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, []);
    expect(result.losses.some((l) => l.includes("no longer exists"))).toBe(true);
    expect(result.issues.map((i) => i.kind)).toContain("lossyExport");
    expect(result.issues.find((i) => i.kind === "lossyExport")!.message).toMatch(/lost \d+ thing/);
    // ⚠ Still plots. A sheet with one dead viewport is a check print, not a failure.
    expect(result.pdf).not.toBeNull();
  });

  it("plots a sheet with no titleblock, and says so", async () => {
    // ⚠ NOT a refusal, though §12.1 says a sheet IS a titleblock plus placed views. Refusing
    // to plot a check print because nobody has drawn a titleblock yet makes the tool useless
    // exactly when it is most useful.
    const sheet = makeSheet(minter.next(), "SK-01", "Sketch");
    model.addSheet(sheet);
    const result = await publishSheet(drawing, model, sheet, []);
    expect(result.pdf).not.toBeNull();
    expect(result.losses.some((l) => l.includes("no titleblock"))).toBe(true);
  });

  it("⚠ raises NOTHING when nothing was lost", async () => {
    // The failure mode this guards: a lossyExport raised on every publish trains people to
    // ignore it, and then it is worth nothing on the day something really is lost.
    const { sheetId } = sheetWithView();
    const result = await publishSheet(drawing, model, model.sheet(sheetId)!, []);
    expect(result.losses).toEqual([]);
    expect(result.issues).toEqual([]);
  });
});

describe("publishing reads the model and changes nothing", () => {
  it("leaves the model and the drawing as it found them", async () => {
    const { sheetId } = sheetWithView();
    syncEmitted(drawing, model, "Setup");
    const before = JSON.stringify(model.snapshot());
    const entitiesBefore = [...drawing.modelSpace().all()].length;
    await publishSheet(drawing, model, model.sheet(sheetId)!, []);
    // ⚠ B7: a view is a query. Publishing one must not write anything back, or two publishes
    // of the same sheet would differ.
    expect(JSON.stringify(model.snapshot())).toBe(before);
    expect([...drawing.modelSpace().all()].length).toBe(entitiesBefore);
  });
});
