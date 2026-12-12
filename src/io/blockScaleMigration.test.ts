import { describe, expect, it } from "vitest";
import { deserialize, serialize, SCHEMA_VERSION } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import { makeBlockRefFields, type BlockDefinitionId } from "../engine/scene/block";
import { DEFAULT_APPEARANCE } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * ⚠⚠ **THE WITNESS FOR THE `.amdr` SCHEMA BUMP, WRITTEN BEFORE THE WIDENING.**
 *
 * `BlockRefEntity.scale` is a uniform `number` and is about to become per-axis
 * (spec.md §7.4, decided 2026-09-05). **Every `.amdr` saved to date holds
 * a scalar**, and entities are stored as raw `JSON.stringify(e)` and read back
 * with `JSON.parse(...) as Entity` — **no per-field schema validates them.** So
 * a widened type without a migration is not a crash, it is a *well-typed lie*:
 * the field says `{x, y}` and the value is `2`.
 *
 * ⚠ These tests exist so the migration has a **failing-then-passing witness**
 * rather than a claim. They pass today against the scalar, and must still pass
 * afterwards — asserting the migrated VALUE, never merely that migration
 * produced an object.
 */
const withRef = (scale: unknown): Drawing => {
  const d = new Drawing("s", "S");
  const defId = d.nextId() as unknown as BlockDefinitionId;
  d.setBlock({ id: defId, name: "DOOR", basePoint: pt(0, 0), entities: [] } as never);
  d.add({
    id: "r1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("DOOR", pt(3, 4), { scale: 1, rotation: 0 }),
    definitionId: defId,
    // ⚠ Written straight in, so this fixture can carry the OLD shape after the
    // type has widened — which is the whole point of it.
    scale,
  } as never);
  return d;
};

const reloaded = (d: Drawing) => {
  const { drawing } = deserialize(serialize(d), "s2");
  return [...drawing.all()].find((e) => e.type === "blockref") as unknown as {
    scale: unknown;
    at: { x: number; y: number };
  };
};

describe("⚠⚠ an OLD .amdr with a scalar scale keeps opening", () => {
  it("a uniform 2 survives the round trip with its VALUE intact", () => {
    const back = reloaded(withRef(2));
    expect(back, "the reference did not survive at all").toBeDefined();
    /**
     * ⚠⚠ **THE VALUE, not the shape.** A migration that produced `{x: 1, y: 1}`
     * from a stored `2` would be a silent, well-typed, wrong answer — and
     * asserting "it is an object with x and y" would pass on it. Whatever shape
     * `scale` ends up, a stored 2 must still mean two.
     */
    /**
     * ⚠⚠ **THIS ASSERTED THE VALUE THROUGH A `typeof` AND SO COULD NOT SEE THE
     * MIGRATION AT ALL.** Written before the widening it read
     * `typeof s === "number" ? s : s.x`, which is true of the un-migrated
     * scalar as well — so it passed whether or not anything ran. **A witness
     * that accepts both shapes is not a witness.** The shape is now asserted
     * with the value.
     */
    expect(back.scale, "the scalar was not widened at all").toEqual({ x: 2, y: 2 });
  });

  it("⚠ a non-integer scalar is not rounded or defaulted on the way through", () => {
    const back = reloaded(withRef(0.375));
    expect(back.scale).toEqual({ x: 0.375, y: 0.375 });
  });

  it("⚠⚠ a NEGATIVE scalar survives — that is a mirror, and 76 in the real drawings are", () => {
    // A uniform negative scale is a rotation by π; defaulting it to 1 would
    // silently un-rotate geometry in a file that already exists.
    expect(reloaded(withRef(-1)).scale).toEqual({ x: -1, y: -1 });
  });

  it("the rest of the reference is undisturbed", () => {
    const back = reloaded(withRef(2));
    expect(back.at).toEqual({ x: 3, y: 4 });
  });

  it("⚠ the schema version is what the writer stamps", () => {
    // Pinned so the bump is a deliberate edit with this file failing beside it,
    // rather than a number that drifts.
    expect(serialize(withRef(2)).version).toBe(SCHEMA_VERSION);
  });
});
