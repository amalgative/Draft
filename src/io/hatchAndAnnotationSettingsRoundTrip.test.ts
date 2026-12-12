import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";

/**
 * ⛔⛔ **HPGAPTOL, HPXLINE AND ANNOALLVISIBLE DID NOT SURVIVE A SAVE.**
 *
 * All three are fields on `Drawing` whose own docblocks call them drawing state
 * — ANNOALLVISIBLE's says it *"travels with the file, exactly as
 * `annotationScale` does"* — and before 2026-09-23 `amdr.ts` wrote none of
 * them. A drafter who set a hatch gap tolerance, let construction lines bound a
 * hatch, or turned off annotative objects at unsupported scales got the
 * defaults back on the next OPEN, with nothing said. Each changes what a sheet
 * PLOTS as, which is why each is drawing state at all.
 *
 * ⚠⚠ Every case asserts a LITERAL fixed before the save, never the drawing
 * against itself: a field the writer drops is absent from both sides of a
 * self-comparison, and that passes (`currentStateRoundTrip.test.ts` says why).
 * And every reopen goes through `adoptFrom`, because OPEN does — a field the
 * reader restores and `adoptFrom` skips is lost just the same.
 */

/** Save and reopen exactly as OPEN does — through `adoptFrom`, not around it. */
const saveAndReopen = (d: Drawing): Drawing => {
  const loaded = deserialize(JSON.parse(JSON.stringify(serialize(d))) as unknown, "reopened");
  const live = new Drawing("reopened", "D");
  live.adoptFrom(loaded.drawing);
  return live;
};

const fresh = (): Drawing => new Drawing("d", "D");

describe("⛔ the hatch and annotation settings survive a save", () => {
  it("⛔ the shipped defaults are what the cases below move AWAY from", () => {
    // ⚠ Asserted, so a changed default cannot turn a case below into a test
    // that passes because the value never moved.
    const d = fresh();
    expect(d.gapTolerance).toBe(0);
    expect(d.hatchConstruction).toBe(false);
    expect(d.annoAllVisible).toBe(true);
  });

  it("⛔⛔ HPGAPTOL comes back at a non-default value", () => {
    const d = fresh();
    d.gapTolerance = 0.5;
    expect(saveAndReopen(d).gapTolerance).toBe(0.5);
  });

  it("⛔⛔ HPXLINE comes back ON", () => {
    const d = fresh();
    d.hatchConstruction = true;
    expect(saveAndReopen(d).hatchConstruction).toBe(true);
  });

  it("⛔⛔ ANNOALLVISIBLE comes back OFF — its default is TRUE", () => {
    const d = fresh();
    d.annoAllVisible = false;
    expect(saveAndReopen(d).annoAllVisible).toBe(false);
  });

  it("⚠⚠ an untouched drawing writes none of them — old and new files are the same bytes", () => {
    const dto = serialize(fresh()) as unknown as Record<string, unknown>;
    expect("gapTolerance" in dto).toBe(false);
    expect("hatchConstruction" in dto).toBe(false);
    expect("annoAllVisible" in dto).toBe(false);
  });

  it("⛔ a file written before them loads on today's defaults", () => {
    // Built from a drawing that DID set all three, then the fields removed — so
    // this is a file that differs from a touched one only by their absence.
    const d = fresh();
    d.gapTolerance = 0.5;
    d.hatchConstruction = true;
    d.annoAllVisible = false;
    const older = serialize(d) as unknown as Record<string, unknown>;
    expect(older.gapTolerance, "the fixture must hold the field it then removes").toBe(0.5);
    delete older.gapTolerance;
    delete older.hatchConstruction;
    delete older.annoAllVisible;
    const loaded = deserialize(older as never, "old").drawing;
    expect(loaded.gapTolerance).toBe(0);
    expect(loaded.hatchConstruction).toBe(false);
    expect(loaded.annoAllVisible).toBe(true);
  });

  it("⚠ a malformed value costs that field and not the file", () => {
    const dto = serialize(fresh()) as unknown as Record<string, unknown>;
    dto.gapTolerance = "wide";
    dto.hatchConstruction = "yes";
    dto.annoAllVisible = 0;
    const loaded = deserialize(dto as never, "bad").drawing;
    expect(loaded.gapTolerance).toBe(0);
    expect(loaded.hatchConstruction).toBe(false);
    expect(loaded.annoAllVisible).toBe(true);
  });

  it("⚠ a negative tolerance is refused by the setter, as it is when typed", () => {
    const dto = serialize(fresh()) as unknown as Record<string, unknown>;
    dto.gapTolerance = -1;
    expect(deserialize(dto as never, "neg").drawing.gapTolerance).toBe(0);
  });

  it("⛔⛔ OPEN resets a live drawing's settings to the file's, rather than keeping the old tab's", () => {
    // The file holds the DEFAULTS (and so none of the three keys); the live
    // drawing it is poured into had all three moved. `adoptFrom` must not let
    // the previous drawing's values survive into this one.
    const live = new Drawing("live", "L");
    live.gapTolerance = 2;
    live.hatchConstruction = true;
    live.annoAllVisible = false;
    live.adoptFrom(deserialize(serialize(fresh()), "file").drawing);
    expect(live.gapTolerance).toBe(0);
    expect(live.hatchConstruction).toBe(false);
    expect(live.annoAllVisible).toBe(true);
  });
});
