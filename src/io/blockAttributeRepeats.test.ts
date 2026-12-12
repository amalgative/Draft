import { describe, expect, test } from "vitest";
import { importDxf } from "./dxfImport";
import { exportDxf } from "../engine/export/dxf";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeText, type BlockRefEntity, type TextEntity } from "../engine/scene/entity";
import { makeBlockRefFields } from "../engine/scene/block";
import { attributeValueOf } from "../engine/scene/blockGeometry";
import { pt } from "../engine/geometry/vec";

/**
 * ⚠⚠ **A DEFINITION MAY DECLARE ONE TAG SEVERAL TIMES, AND THE VALUES DIFFER.**
 *
 * `BlockRefEntityFields.attributes` was `Record<tag, string>`, so a definition
 * with several placeholders sharing a tag gave every one of them the SAME
 * value. Measured in `Dev/Test files/CAD/basement_v1.dxf`, which is one of the
 * real drawings:
 *
 *     X-TBLK-24x36   43 ATTDEF, 13 distinct   insert #9   43 ATTRIB
 *       tag '-'         x24   values DIFFER
 *       tag '00.00.00'  x8    values DIFFER
 *     CZ ROOM TAG     3 ATTDEF,  2 distinct   insert #203  3 ATTRIB
 *       tag 'XXX'       x2    values ['BATH', '']
 *
 * ⚠ **Both cases were drawn wrongly and they are wrong in different ways.** A
 * title block drew four IDENTICAL revision rows; a room tag printed `BATH`
 * twice where the drawing shows it once and blank once.
 *
 * ⚠⚠ **The room tag is the case that refuted the old design's own
 * justification.** `attributeDefsOf` says two placeholders sharing a tag is
 * *"a legitimate way to show a room number twice on one symbol"* — and the one
 * real file we hold does not do that anywhere. Every repeated tag in it carries
 * differing values, the room tag included.
 *
 * ## ⚠ What this does NOT change
 *
 * The PROMPT still asks once per distinct tag and writes its answer to every
 * placeholder sharing it, so editing behaves exactly as before. A drafter can
 * now SEE a correct revision table and cannot yet retype one row alone. That is
 * a deliberate limit, not an oversight.
 */

let n = 0;
const ids = () => `x${++n}`;

/**
 * A block with two placeholders under one tag — a revision table in miniature.
 *
 * ⚠ The two values DIFFER and neither is empty in the first case, because
 * `['BATH', '']` and `['REV A', 'REV B']` fail differently: an empty second
 * value is indistinguishable from "no value stored" unless the first is
 * non-empty and reaches only the first placeholder.
 */
function drawingWith(values: [string, string]): Drawing {
  const d = new Drawing("d1", "D");
  const first = makeText("p1", pt(1, 1), "-", 2.5, "0", { tag: "REV" });
  const second = makeText("p2", pt(1, 4), "-", 2.5, "0", { tag: "REV" });
  d.setBlock({ id: "TBLK", name: "TBLK", basePoint: pt(0, 0), entities: [first, second] });
  d.add({
    id: d.nextId(),
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("TBLK", pt(5, 5), {
      attributes: { [first.id]: values[0], [second.id]: values[1] },
    }),
  });
  return d;
}

/** What each placeholder of the imported reference actually draws. */
function drawn(text: string): string[] {
  const back = importDxf(text, ids);
  const ref = back.entities.find((e) => e.type === "blockref") as BlockRefEntity;
  // ⚠ BY NAME. `blocks[0]` is `*Model_Space` — the importer returns the two
  // space records alongside real definitions, and indexing past them is how
  // this helper read an empty list on its first run.
  const block = back.blocks.find((b) => b.id === "TBLK")!;
  return (block.entities as TextEntity[]).filter((e) => e.tag).map((e) => attributeValueOf(e, ref));
}

describe("⚠⚠ two placeholders, one tag, two values", () => {
  test("a revision table survives a DXF round trip with its rows DISTINCT", () => {
    // The claim in one line: before this, both rows read "REV A".
    expect(drawn(exportDxf(drawingWith(["REV A", "REV B"])).text)).toEqual(["REV A", "REV B"]);
  });

  test("⚠ and the room-tag case — a value and a BLANK — keeps the blank blank", () => {
    // ⚠ `['BATH', '']` is the real shape from `CZ ROOM TAG`, and it is the one
    // the old code got wrong in the visible direction: it printed BATH twice.
    // An assertion on two non-empty values would not have caught that, because
    // the failure mode is a value appearing where nothing should be.
    expect(drawn(exportDxf(drawingWith(["BATH", ""])).text)).toEqual(["BATH", ""]);
  });

  test("⚠⚠ the export writes BOTH values, not one twice", () => {
    // Read off the file rather than the round trip, because a reader and a
    // writer that made the same mistake would agree. `attributesOf` walks the
    // definition, so the file gets one ATTRIB per placeholder; what is asserted
    // here is that their group-1 contents differ.
    const text = exportDxf(drawingWith(["REV A", "REV B"])).text;
    const lines = text.split("\n").map((l) => l.trim());
    const values: string[] = [];
    for (let i = 0; i < lines.length - 1; i++) {
      if (lines[i] === "0" && lines[i + 1] === "ATTRIB") {
        for (let j = i + 2; j < lines.length - 1 && lines[j] !== "0"; j += 2) {
          if (lines[j] === "1") values.push(lines[j + 1]);
        }
      }
    }
    expect(values).toEqual(["REV A", "REV B"]);
  });
});

describe("⚠⚠ files written before today still read — the tag lookup IS the migration", () => {
  /**
   * ⚠ `reviveEntity` cannot do this conversion: it receives an entity and has
   * no block table, so it cannot know which placeholder a tag meant. The
   * fallback in `attributeValueOf` is the migration, and it lives at the one
   * point where the definition is in scope. These two tests are what hold it.
   */
  const oldShape = (): { block: TextEntity[]; ref: BlockRefEntity } => {
    const first = makeText("p1", pt(1, 1), "-", 2.5, "0", { tag: "REV" });
    const second = makeText("p2", pt(1, 4), "-", 2.5, "0", { tag: "REV" });
    const ref = {
      id: "r1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("TBLK", pt(5, 5), { attributes: { REV: "OLD" } }),
    } as BlockRefEntity;
    return { block: [first, second], ref };
  };

  test("a tag-keyed map still resolves — today's behaviour, not a regression", () => {
    // ⚠ BOTH placeholders read "OLD", which is exactly what the old code did.
    // The point of the fallback is that an existing drawing is unchanged, not
    // that it is retroactively fixed — nothing in the file says which row was
    // which, so inventing a split would be worse than keeping what it showed.
    const { block, ref } = oldShape();
    expect(block.map((p) => attributeValueOf(p, ref))).toEqual(["OLD", "OLD"]);
  });

  test("⚠⚠ and a placeholder-keyed map is NOT re-collapsed by the fallback", () => {
    // The other half, and the one that would fail if the lookups were ordered
    // the other way round. A file written today must not be read through the
    // tag path, or every row would go back to sharing a value.
    const { block } = oldShape();
    const ref = {
      id: "r2",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("TBLK", pt(5, 5), {
        // ⚠ Both keys present at once, which is what a drawing part-way through
        // its life looks like: a tag key left over and a placeholder key added.
        attributes: { REV: "OLD", [block[0].id]: "NEW A", [block[1].id]: "NEW B" },
      }),
    } as BlockRefEntity;
    expect(block.map((p) => attributeValueOf(p, ref))).toEqual(["NEW A", "NEW B"]);
  });
});

/**
 * ⚠⚠ A REFERENCE MAY BE READ BEFORE ITS DEFINITION EXISTS.
 *
 * An INSERT inside a paper-space BLOCK is parsed during the BLOCKS section, and
 * the block it names can be declared LATER in that same section. Measured in
 * `basement_v1.dxf`: `X-TBLK-24x36`'s INSERT sits in `*Paper_Space14` at record
 * #16 and its definition is at record #17.
 *
 * ⚠ The first version of this feature resolved the definition during the walk,
 * so four of the file's five repeated-tag references keyed correctly and the
 * fifth — the 43-placeholder title block, the one the whole change was for —
 * silently fell back to tag keying. **Every test passed.** It was found by
 * measuring the real file afterwards, not by the suite.
 *
 * ⚠⚠ So this fixture puts the INSERT FIRST on purpose. A DXF written by Draft
 * happens to emit definitions before paper space, which is exactly why a
 * round-trip test cannot reach this case.
 */
const OUT_OF_ORDER = [
  "0", "SECTION", "2", "BLOCKS",
  // The HOST block comes FIRST, carrying an INSERT of a block not yet declared.
  // ⚠ Any host does: what matters is that the reference is read while `blocks`
  // is still being built. `basement_v1.dxf` reaches this through a paper-space
  // block, which additionally needs LAYOUT wiring this fixture does not need.
  "0", "BLOCK", "2", "HOST", "10", "0", "20", "0",
  "0", "INSERT", "2", "LATE", "10", "5", "20", "5",
  "0", "ATTRIB", "1", "ROW A", "2", "REV", "10", "1", "20", "1",
  "0", "ATTRIB", "1", "ROW B", "2", "REV", "10", "1", "20", "4",
  "0", "SEQEND",
  "0", "ENDBLK",
  // ...and the definition second.
  "0", "BLOCK", "2", "LATE", "10", "0", "20", "0",
  "0", "ATTDEF", "1", "-", "2", "REV", "10", "1", "20", "1", "40", "2.5",
  "0", "ATTDEF", "1", "-", "2", "REV", "10", "1", "20", "4", "40", "2.5",
  "0", "ENDBLK",
  "0", "ENDSEC",
  "0", "SECTION", "2", "ENTITIES", "0", "ENDSEC",
  "0", "EOF",
].join("\n");

describe("⚠⚠ a definition declared AFTER the reference that uses it", () => {
  test("still keys by placeholder — the resolution is a second pass", () => {
    const back = importDxf(OUT_OF_ORDER, ids);
    const late = back.blocks.find((b) => b.id === "LATE");
    const host = back.blocks.find((b) => b.id === "HOST");
    expect(late, "the late definition was not read").toBeDefined();
    expect(host, "the host block was not read").toBeDefined();
    if (!late || !host) return;
    const ref = host.entities.find((e) => e.type === "blockref") as BlockRefEntity | undefined;
    expect(ref, "the nested reference was not read").toBeDefined();
    if (!ref) return;
    // ⚠ The assertion that fails on the order-dependent version: both rows read
    // "ROW A" there, because `blocks.find` returned undefined during the walk
    // and every value collapsed onto the shared tag.
    expect((late.entities as TextEntity[]).filter((e) => e.tag).map((e) => attributeValueOf(e, ref)))
      .toEqual(["ROW A", "ROW B"]);
  });
});
