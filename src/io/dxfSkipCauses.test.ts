import { describe, expect, it } from "vitest";
import { DXF_SKIP_CAUSES, importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";

/**
 * ⛔⛔ **FIVE CAUSES WERE COLLAPSED INTO ONE NUMBER.**
 *
 * A DXF record is skipped for five distinguishable reasons, and a drafter was
 * told *"{entities} malformed and skipped."* — a count with no place to look.
 * §13.2's own rationale is that a cause is what they can act on.
 *
 * ⚠⚠ **Keying by CAUSE is allowed where keying by TYPE is not**, and the
 * objection it must not erase is recorded at `skippedCauses`: *"reporting a
 * malformed record as an unsupported TYPE is what made this repo's own DXF
 * priority table wrong four times."* **A broken record's own type is
 * untrustworthy; the reader's reason for rejecting it is not.**
 */
let n = 0;
const ids = () => `e${++n}` as EntityId;
const dxf = (body: string): string =>
  ["0", "SECTION", "2", "ENTITIES", body, "0", "ENDSEC", "0", "EOF"].join("\n");
const run = (body: string) => importDxf(dxf(body), ids);

describe("⛔ a skipped DXF record says WHY", () => {
  it("⛔⛔ names an unreadable number rather than counting it", () => {
    // Group 10 present and not a number: the record is damaged, not unsupported.
    const r = run(["0", "LINE", "8", "0", "10", "not-a-number", "20", "0", "11", "1", "21", "1"].join("\n"));
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.unreadableNumber, 1]]);
    expect(r.skipped, "and the total a drafter already reads still says one").toBe(1);
  });

  it("⛔ names a POLYLINE whose vertices gave nothing", () => {
    const r = run(["0", "POLYLINE", "8", "0", "0", "SEQEND"].join("\n"));
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.polylineVertices, 1]]);
  });

  it("⛔ names an ATTRIB that belongs to no INSERT", () => {
    // ⚠ Draft HAS attributes, so this is damage rather than something missing —
    // which is exactly why it must not be reported as an unsupported TYPE.
    const r = run(["0", "ATTRIB", "8", "0", "10", "0", "20", "0"].join("\n"));
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.strayAttribute, 1]]);
  });

  /**
   * ⛔⛔ **THE TOTAL IS DERIVED, so the two cannot drift.** A breakdown that
   * disagreed with the number beside it would be worse than no breakdown: the
   * drafter would have two facts and no way to choose.
   */
  it("⛔⛔ the total is the sum of the causes, whatever the mixture", () => {
    const r = run(
      [
        ["0", "LINE", "8", "0", "10", "bad", "20", "0", "11", "1", "21", "1"].join("\n"),
        ["0", "POLYLINE", "8", "0", "0", "SEQEND"].join("\n"),
        ["0", "ATTRIB", "8", "0", "10", "0", "20", "0"].join("\n"),
      ].join("\n"),
    );
    const total = [...r.skippedCauses.values()].reduce((a, b) => a + b, 0);
    expect(r.skipped).toBe(total);
    expect(r.skippedCauses.size, "three different causes, not one bucket of three").toBe(3);
  });

  /**
   * ⚠ CONTROL — a clean file names nothing. A reader that reported a cause for
   * every record would satisfy every case above.
   */
  it("⚠ CONTROL — a sound drawing skips nothing and names nothing", () => {
    const r = run(["0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "0"].join("\n"));
    expect(r.entities.length).toBeGreaterThan(0);
    expect([...r.skippedCauses]).toEqual([]);
    expect(r.skipped).toBe(0);
  });

  /**
   * ⛔ **The distinction the objection is about, asserted directly.** An entity
   * type Draft cannot represent goes to `unsupported` KEYED BY TYPE; a damaged
   * record goes to `skippedCauses` keyed by cause. **Mixing them is what made
   * the priority table wrong four times.**
   */
  it("⛔ unrepresentable is a TYPE, damaged is a CAUSE, and they do not mix", () => {
    // ⚠ LIGHT, not 3DSOLID: a 3DSOLID is read since 2026-09-24, and one with no
    // model is refused by REASON on its own channel (`DxfImportResult.solids`).
    const r = run(["0", "LIGHT", "8", "0"].join("\n"));
    expect([...r.unsupported], "a type Draft lacks").toEqual([["LIGHT", 1]]);
    expect([...r.skippedCauses], "and nothing damaged about it").toEqual([]);
  });

  it("⚠ the cause vocabulary is pinned — seven, and these seven", () => {
    expect(Object.values(DXF_SKIP_CAUSES)).toEqual([
      "unreadable number",
      "polyline without usable vertices",
      "multileader with no geometry",
      "attribute outside a reference",
      "broken record",
      // ⚠ The two mesh causes, 2026-09-24 (`dxfMesh.ts`): a mesh is refused
      // WHOLE when damaged, and a face with no area has nothing to draw.
      "mesh face naming a missing vertex",
      "mesh without usable faces",
    ]);
  });
});
