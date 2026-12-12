import { describe, expect, it } from "vitest";
import { createDrawing, Drawing } from "./drawing";
import { makeLine } from "./entity";
import { MODEL_SPACE, PAPER_SIZES } from "./layout";
import { WORLD_UCS } from "./ucs";
import { PRESET_VIEWS } from "../render3d/views";
import { pt } from "../geometry/vec";

/**
 * `Drawing.adoptFrom` — the step OPEN takes AFTER a file has been read
 * correctly (`src/commands/file/fileCommands.ts`).
 *
 * ⚠⚠ **THIS METHOD HAD NO TEST AT ALL, and it is the last thing that touches a
 * drawing on its way in.** Every existing assertion about loading stops at
 * `deserialize`'s output, which is a DIFFERENT `Drawing` instance from the one
 * the app goes on using: `deserialize` builds a fresh drawing, and `file.open`
 * then pours it into the live instance so views, the command session and the
 * dock panel keep their reference. A field `deserialize` restores perfectly and
 * `adoptFrom` does not carry is lost with the whole suite green — the reader is
 * right, and nothing compares the two lists.
 *
 * So these tests are written against ONE question: after `adoptFrom`, is the
 * target drawing indistinguishable from the source? They are deliberately not
 * organised by which fields happened to be broken.
 */

/** A drawing with something in every place a reopen has to bring back. */
function populated(): Drawing {
  const d = createDrawing();
  d.setAuthorTag("k7");

  d.add(makeLine("m1", pt(0, 0), pt(10, 0), "0"));
  d.add(makeLine("m2", pt(0, 0), pt(0, 10), "0"));

  const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size, "layout:7");
  d.setActiveSpace(sheet.id);
  d.add(makeLine("p1", pt(1, 1), pt(2, 2), "0"));

  d.annotationScale = 1 / 48;
  d.ltscale = 48;
  d.gridLimits = { minX: 0, minY: 0, maxX: 100, maxY: 50, on: true };
  d.ucs.save("site");
  d.views.save({
    name: "north",
    target: { x: 10, y: 20, z: 0 },
    halfHeight: 50,
    azimuth: PRESET_VIEWS.sw.azimuth,
    elevation: PRESET_VIEWS.sw.elevation,
    visualStyle: "wireframe",
    ucs: WORLD_UCS,
    space: MODEL_SPACE,
  });
  d.setPlotStyleTables([{ name: "mono", styles: [] }]);

  // Saved while a sheet was current — which is an ordinary thing for a drafter
  // to do, and the state the file records.
  d.setActiveSpace(sheet.id);
  return d;
}

describe("adoptFrom carries the whole drawing (§9, §16.3, §16.4, §18.2)", () => {
  it("keeps every layout", () => {
    // A sheet is not geometry; it is the page geometry sits on, with its paper
    // size, its plot style table and its own space. Losing it loses all three.
    // ⚠ "Sheet 1" is `createDrawing`'s own — a new document starts with a sheet —
    // so a faithful adopt brings back TWO.
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.layouts().map((l) => l.name)).toEqual(["Sheet 1", "Plan"]);
  });

  it("keeps a layout's own id, so its entities can still find their space", () => {
    // §18/§9: an entity delta names the space it happened in by layout id. A
    // sheet restored under a fresh id comes back as a blank page.
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.layouts().find((l) => l.name === "Plan")?.id).toBe("layout:7");
  });

  it("keeps MODEL geometry when the source was saved on a sheet", () => {
    // ⚠ The sharpest case. `all()` iterates the ACTIVE space, so a source whose
    // current space is a layout hands over that SHEET's contents — and they
    // land in the target's model space. The model's own geometry is simply
    // absent, and a drafter sees their building replaced by their title block.
    const target = createDrawing();
    target.adoptFrom(populated());
    target.setActiveSpace(MODEL_SPACE);
    expect([...target.all()].map((e) => e.id).sort()).toEqual(["m1", "m2"]);
  });

  it("keeps PAPER geometry on its own sheet", () => {
    const target = createDrawing();
    target.adoptFrom(populated());
    target.setActiveSpace("layout:7");
    expect([...target.all()].map((e) => e.id)).toEqual(["p1"]);
  });

  it("restores which space was current", () => {
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.activeSpace).toBe("layout:7");
  });

  it("carries the author tag, so the next id is still this author's", () => {
    // §18.2: the tag is how a merge knows who minted a handle. Dropped, the
    // drawing silently re-scopes itself to a NEW tag on the next save, and
    // every version row starts printing "by <tag>" that `authorSuffix` exists
    // to suppress.
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.author).toBe("k7");
  });

  it("carries the annotation scale", () => {
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.annotationScale).toBeCloseTo(1 / 48);
  });

  it("⚠ carries the linetype scale", () => {
    // §7.2's LTSCALE moved onto the drawing on 2026-08-11 because a dash pattern
    // is stated in the drawing's units. Dropped HERE it would be a template's
    // linetypes reverting to solid the moment the file is opened, with the
    // reader and the writer both correct — which is this seam's whole history.
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.ltscale).toBe(48);
  });

  it("carries the grid limits", () => {
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.gridLimits).toMatchObject({ minX: 0, minY: 0, maxX: 100, maxY: 50, on: true });
  });

  it("carries named UCSs and named views", () => {
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.ucs.list().map((u) => u.name)).toEqual(["site"]);
    expect(target.views.list().map((v) => v.name)).toEqual(["north"]);
  });

  it("carries plot style tables", () => {
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.plotStyleTables().map((t) => t.name)).toEqual(["mono"]);
  });

  it("counts the whole drawing, not just the space that happens to be current", () => {
    // What OPEN reports. `count` is the ACTIVE space's, so a drawing restored
    // onto its sheet described itself by the one line on that sheet.
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.activeSpace).toBe("layout:7");
    expect(target.count, "the current sheet").toBe(1);
    expect(target.totalCount, "the drawing").toBe(3);
  });

  it("adding a sheet after a reopen does not destroy one that came back", () => {
    /**
     * ⚠⚠ The defect this fix EXPOSED, and the reason it ships with it. `layoutSeq`
     * counts sheets minted this session; a loaded drawing's ids come from its
     * file, so the counter sits behind them and the next sheet is minted onto an
     * id another sheet already holds. Before layouts were restored at all there
     * was nothing to collide with — one data loss was hiding another.
     */
    const target = createDrawing();
    target.adoptFrom(populated());
    expect(target.layouts().map((l) => l.name)).toEqual(["Sheet 1", "Plan"]);

    const added = target.addLayout("Test", PAPER_SIZES["ARCH-A"].size);
    expect(added.id, "not an id another sheet is holding").not.toBe("layout:7");
    expect(target.layouts().map((l) => l.name)).toEqual(["Sheet 1", "Plan", "Test"]);
    // The sheet it would have replaced still has its geometry.
    target.setActiveSpace("layout:7");
    expect([...target.all()].map((e) => e.id)).toEqual(["p1"]);
  });

  it("leaves nothing of what the target held before", () => {
    // Adopting is a REPLACEMENT, not a merge: the previous drawing's geometry
    // and sheets must be gone, or opening a second file shows both at once.
    const target = createDrawing();
    target.add(makeLine("old", pt(0, 0), pt(1, 1), "0"));
    target.addLayout("Stale", PAPER_SIZES["ARCH-B"].size, "layout:99");
    target.adoptFrom(populated());
    expect(target.layouts().map((l) => l.name)).toEqual(["Sheet 1", "Plan"]);
    expect(target.get("old")).toBeUndefined();
  });
});
