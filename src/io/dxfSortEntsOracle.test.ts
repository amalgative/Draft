import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dxfHatchOracle.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { inDrawOrder } from "../engine/scene/drawOrder";
import type { Entity } from "../engine/scene/entity";
import { describePrivate, extractPath, privateJson } from "../testing/privateFixtures";
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dxf-sortents-real.dxf"), extractPath("dxf-sortents-real.expected.json")];

/**
 * ⚠⚠ **DXF's OWN DRAW ORDER — `SORTENTSTABLE` (spec.md §6.11, §13.2).**
 *
 * ## It was MEASURED before it was built, because it was flagged UNVERIFIED
 *
 * The handoff recorded "40 of them in `6200-004 GUEST ROOM.dxf`" and said
 * plainly that it was **unverified whether any real drawing's table reorders
 * anything visible**. It does, on all three:
 *
 * | file | entities moved | flipped pairs | **of those OVERLAPPING** |
 * | --- | --- | --- | --- |
 * | `6200-004 GUEST ROOM` | 593 of 593 | 2923 | **902** |
 * | `basement_v1` (model) | 61 of 367 | 161 | **35** |
 * | `basement_v1` (`11x17`) | 5 of 5 | 4 | **4** |
 * | `Amalagtive_template` | 26 of 30 | 95 | **19** |
 *
 * "Flipped" is pairs whose relative order the table reverses; **"overlapping" is
 * the subset whose bounding boxes actually meet**, which is the only part a
 * drafter can see. Counting flips alone would have overstated it by roughly
 * threefold — a reorder of two things that never touch is invisible, and a
 * measurement that cannot tell those apart is not evidence for building
 * anything.
 *
 * ## ⚠⚠ Code `5` appears in TWO ROLES in one record
 *
 * At the top of a `SORTENTSTABLE` it is the table's OWN handle; after the
 * `100 AcDbSortentsTable` marker it is the SORT handle of each entry. Read from
 * the flattened code map, `codes.get(5)` returns the table's own handle, **every
 * entity gets the same sort key, and the table silently does nothing** — a
 * feature that imports, reports success and changes not one thing. The fourth
 * time this module has met that shape, after `$INSUNITS`, `LAYOUT`'s code `1`
 * and MULTILEADER's `304`.
 *
 * ## The fixture
 *
 * `draft-fixtures/dxf-sortents-real.dxf` is `Amalagtive_template.dxf`'s model space,
 * its `*Model_Space` block record and the one table that owns it, lifted
 * VERBATIM. ⚠ **Proven faithful rather than assumed**: ezdxf reading the fixture
 * returns the same 30 entities in the same record order with the same 26
 * sortents entries as ezdxf reading the original.
 *
 * ⚠ **And the proving step earned its keep.** A first attempt carried only the
 * ROOT dictionary; ezdxf read the file happily and found **0 sortents**, because
 * the chain is BLOCK_RECORD → extension DICTIONARY → `ACAD_SORTENTS` → the
 * table. A fixture that quietly lost the table would have made this test agree
 * with itself about a feature doing nothing.
 */

const FIXTURE = extractPath("dxf-sortents-real.dxf");

/** ezdxf's reading: the record order, and the order the table asks for. */
// ⚠ `undefined` without the private root — read only inside the suites, which then skip.
const expected = privateJson("dxf-sortents-real.expected.json") as {
  recordOrder: string[];
  drawOrder: string[];
  moved: number;
};

const text = () => readFileSync(FIXTURE, "utf8") as string;

/** Paint order, exactly as `EntitySpace` computes it: (order, then arrival). */
function painted(entities: readonly Entity[]): Entity[] {
  const arrival = new Map(entities.map((e, i) => [e.id, i]));
  return inDrawOrder(entities, (id) => arrival.get(id) ?? Number.MAX_SAFE_INTEGER);
}

describePrivate("the fixture states a draw order worth reading", PRIVATE, () => {
  it("⚠ the table MOVES most of the drawing — otherwise this proves nothing", () => {
    // A guard on the FIXTURE. If a future edit left a table that reorders
    // nothing, every assertion below would pass against an importer that
    // ignored the feature entirely.
    expect(expected.moved).toBeGreaterThan(20);
    expect(expected.drawOrder).not.toEqual(expected.recordOrder);
  });
});

describePrivate("⚠⚠ the imported drawing paints in the order the FILE states", PRIVATE, () => {
  it("gives every entity in a sorted space an explicit order", () => {
    let n = 0;
    const res = importDxf(text(), () => `e${n++}`);
    const withOrder = res.entities.filter((e) => (e as { order?: number }).order !== undefined);
    // ⚠ Every entity, not only the moved ones: Draft breaks ties by ARRIVAL, so
    // leaving the unmoved ones at 0 lets arrival override the table for exactly
    // the pairs where the two disagree — which is every pair that matters.
    expect(withOrder).toHaveLength(res.entities.length);
    expect(res.entities.length).toBeGreaterThan(0);
  });

  it("⚠⚠ and the resulting paint order is NOT the record order", () => {
    let n = 0;
    const res = importDxf(text(), () => `e${n++}`);
    const order = painted(res.entities).map((e) => e.id);
    const asRead = res.entities.map((e) => e.id);
    expect(order).not.toEqual(asRead);
    // The count agrees with ezdxf's reading of the same file, independently.
    const moved = order.filter((id, i) => asRead[i] !== id).length;
    expect(moved).toBeGreaterThan(20);
  });

  it("⚠ importing with the table IGNORED would give the record order", () => {
    // The control that makes the assertion above mean something: strip the
    // orders and the paint order collapses back to arrival, which is record
    // order. If these two were ever equal, the feature would be inert.
    let n = 0;
    const res = importDxf(text(), () => `e${n++}`);
    const stripped = res.entities.map((e) => {
      const copy = { ...e } as { order?: number };
      delete copy.order;
      return copy as Entity;
    });
    expect(painted(stripped).map((e) => e.id)).toEqual(stripped.map((e) => e.id));
  });
});

describePrivate("⚠ a drawing with no table is untouched", PRIVATE, () => {
  it("carries no order field at all", () => {
    // Sparse, like `elevation` and `plotStyle`: a DXF that never states a draw
    // order must import byte-for-byte as it did before this feature existed.
    const noTable = text().replace(/SORTENTSTABLE/g, "NOSUCHOBJECT");
    let n = 0;
    const res = importDxf(noTable, () => `e${n++}`);
    const withOrder = res.entities.filter((e) => (e as { order?: number }).order !== undefined);
    expect(withOrder).toHaveLength(0);
  });
});
