import { describe, expect, it } from "vitest";
import { Drawing, createDrawing } from "./drawing";
import { makeLine } from "./entity";
import { serialize } from "../../io/amdr";
import { pt } from "../geometry/vec";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * ⚠⚠ **`modified` MEANS "the bytes a save would write have changed".**
 *
 * `notify()` set the dirty flag AND told the views to repaint, which are two
 * different questions answered by one call. So merely CLICKING an object marked
 * the drawing unsaved — and `OPEN` and `NEW` then refused with "This drawing has
 * unsaved changes" over a drawing nobody had edited, while `SAVE` had something
 * to write that was byte-identical to the file already on disk.
 *
 * ⚠ **It was invisible until multi-document put a dirty dot on a tab**, and then
 * it blocked that tab's own close button. A flag nothing displays is a flag
 * nobody checks.
 *
 * ⚠ **The rule is testable rather than remembered**: take the bytes, do the
 * thing, take the bytes again. If they match, `modified` must be false — which
 * is a stronger statement than "selection is exempt" and does not need updating
 * when a new non-persisted field appears.
 */

const bytes = (d: Drawing) => JSON.stringify(serialize(d));

/** A saved drawing with something in it to act on. */
function saved(): Drawing {
  const d = new Drawing("d", "D");
  d.add(makeLine("L", pt(0, 0), pt(10, 0), d.activeLayer));
  d.add(makeLine("M", pt(0, 5), pt(10, 5), d.activeLayer));
  d.markSaved();
  return d;
}

/**
 * ⛔⛔ **MEASURING THE ONE STATE EVERY FIXTURE BELOW ERASES.**
 *
 * Every case in this file starts from `saved()`, which calls `markSaved()` — so
 * the whole guard only ever asks *"does X dirty an ALREADY-SAVED drawing?"* and
 * **never whether a FRESH one is clean.** A brand-new blank drawing was reported
 * carrying the dirty dot before anything touched it; this file was green.
 */
describe("⛔⛔ a drawing nobody has touched is not modified", () => {
  it("⛔ a bare `new Drawing` is clean", () => {
    expect(new Drawing("d", "D").modified, "the constructor itself dirties").toBe(false);
  });

  it("⛔ and so is a document from `createDrawing`, which configures it", () => {
    const d = createDrawing();
    expect(
      d.modified,
      "a freshly created document is already modified — it mints an author tag " +
        "and adds a sheet, and both notify",
    ).toBe(false);
  });

  it("⛔ setting the units a NEW drawing is created with does not dirty it", () => {
    const d = createDrawing();
    // ⚠ What `file.new` does for a blank drawing: the units go to the SETTINGS
    // store, not to the drawing, so they must not touch this flag at all.
    useSettingsStore.getState().setUnits({ baseUnit: "millimeters" });
    expect(d.modified, "a settings change dirtied a drawing").toBe(false);
  });

  /**
   * ⚠⚠ **The other half, and the reason this is not a licence to never set the
   * flag**: `annotationScale` IS persisted, so changing it MUST dirty. If a
   * drafter's very first action is to pick a scale, the dot is CORRECT — which
   * is why the report had to be measured rather than believed.
   */
  it("⚠ but the annotation scale IS saved, so changing it dirties correctly", () => {
    const d = createDrawing();
    const before = bytes(d);
    d.annotationScale = 4;
    expect(bytes(d), "annotationScale is not persisted, so this proves nothing").not.toBe(before);
    expect(d.modified).toBe(true);
  });
});

describe("what marks a drawing modified", () => {
  it("⚠⚠ selecting does not, because a selection is not saved", () => {
    const d = saved();
    const before = bytes(d);
    d.setSelection(["L"]);
    expect(bytes(d), "the fixture persists selection, so this proves nothing").toBe(before);
    expect(d.modified, "clicking an object marked the drawing unsaved").toBe(false);
  });

  it("⚠ nor does adding to, removing from, or clearing one", () => {
    const d = saved();
    const before = bytes(d);
    d.setSelection(["L"]);
    d.addToSelection(["M"]);
    d.removeFromSelection(["L"]);
    d.clearSelection();
    expect(bytes(d)).toBe(before);
    expect(d.modified).toBe(false);
  });

  it("⚠⚠ but a real edit still does — or the flag would mean nothing", () => {
    // The guard against 'fixing' this by never setting the flag at all.
    const d = saved();
    const before = bytes(d);
    d.add(makeLine("N", pt(0, 9), pt(10, 9), d.activeLayer));
    expect(bytes(d)).not.toBe(before);
    expect(d.modified, "an added entity did not mark the drawing modified").toBe(true);
  });

  it("⚠ and so does deleting one", () => {
    const d = saved();
    d.remove(["L"]);
    expect(d.modified).toBe(true);
  });

  it("⚠ a layer change is a real edit, because layers ARE saved", () => {
    // The other side of the rule: `repaint` is not for everything that feels
    // incidental, only for what the file does not carry.
    const d = saved();
    d.updateLayer(d.activeLayer, { color: "#ff0000" });
    expect(d.modified).toBe(true);
  });
});

/**
 * ⚠⚠ **A flag that changes silently is a flag no view can show.**
 *
 * `markSaved()` cleared `dirty` and `filePath` was a plain field, so neither
 * told the listeners. Nothing displayed either live until multi-document put a
 * tab strip on screen — and then a drawing opened from `stair core.amdr` kept a
 * tab labelled `Drawing1` with a dirty dot on it, which blocked that tab's own
 * close button. **Found by driving; the unit tests were all green.**
 */
describe("the views are told when either changes", () => {
  const watched = () => {
    const d = saved();
    let n = 0;
    d.subscribe(() => n++);
    return { d, count: () => n };
  };

  it("⚠⚠ marking a drawing saved repaints", () => {
    const { d, count } = watched();
    d.add(makeLine("N", pt(0, 9), pt(10, 9), d.activeLayer));
    const before = count();
    d.markSaved();
    expect(count(), "markSaved told nobody").toBeGreaterThan(before);
    expect(d.modified).toBe(false);
  });

  it("⚠ and marking an already-saved one does not repaint for nothing", () => {
    // The guard against fixing it with an unconditional notify: a repaint per
    // no-op save would run the whole shell on every autosave tick.
    const { d, count } = watched();
    const before = count();
    d.markSaved();
    expect(count()).toBe(before);
  });

  it("⚠⚠ naming the file repaints, and does NOT mark the drawing modified", () => {
    const { d, count } = watched();
    const before = count();
    d.filePath = "/tmp/stair core.amdr";
    expect(count(), "the tab could not learn which file it is").toBeGreaterThan(before);
    // ⚠ Both halves: a repaint that dirtied would put the dot straight back.
    expect(d.modified, "naming the file marked the drawing unsaved").toBe(false);
    expect(d.filePath).toBe("/tmp/stair core.amdr");
  });

  it("⚠ setting the same path again is not a change", () => {
    const { d, count } = watched();
    d.filePath = "/tmp/a.amdr";
    const before = count();
    d.filePath = "/tmp/a.amdr";
    expect(count()).toBe(before);
  });
});

/**
 * ⛔⛔ **THE ONE STATED EXCEPTION TO THIS FILE'S RULE: the saved VIEW.**
 *
 * The rule above is *"a change to the bytes dirties"*, and the view IS in the
 * bytes — `serialize` writes `savedView` so a drawing reopens where it was left
 * (decided 2026-10-02: reopen the saved view). **The ruling is that it
 * must not dirty**: a drawing that was only looked at — opened, panned, zoomed
 * — must not ask to be saved. The view rides along with the next save the
 * drafter makes for their own reasons, as it does in other CAD programs.
 *
 * ⚠ Stated as a measurement, both halves: the bytes DO change (or this case
 * proves nothing), and `modified` does NOT.
 */
describe("⛔⛔ the saved view changes the bytes and does NOT mark the drawing modified", () => {
  it("⛔⛔ a pan's recorded view is in the file, and the drawing is still clean", () => {
    const d = saved();
    const before = bytes(d);
    d.savedView = { space: d.activeSpace, centre: { x: 3, y: 4 }, halfHeight: 25 };
    expect(bytes(d), "savedView is not persisted, so this proves nothing").not.toBe(before);
    expect(d.modified, "looking at the drawing marked it unsaved").toBe(false);
  });
});
