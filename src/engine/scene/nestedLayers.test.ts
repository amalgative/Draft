import { describe, expect, it } from "vitest";
import {
  layerChain,
  layerSelectable,
  layerState,
  layerVisible,
  makeLayer,
  wouldCycle,
  type Layer,
} from "./layer";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, type Entity } from "./entity";

/**
 * §7.1's NESTED LAYERS — "a parent/child hierarchy, as some 3D modellers have,
 * where hiding a parent hides its children". That section's remaining `[OPEN]`.
 */
function table(...layers: Layer[]) {
  const byId = new Map(layers.map((l) => [l.id, l]));
  return { byId, lookup: (id: string) => byId.get(id) };
}

const child = (name: string, parent: string): Layer => ({ ...makeLayer(name), parent });

describe("the chain", () => {
  it("is the layer alone when it has no parent", () => {
    const t = table(makeLayer("Walls"));
    expect(layerChain(t.byId.get("Walls")!, t.lookup).map((l) => l.id)).toEqual(["Walls"]);
  });

  it("runs NEAREST FIRST, up through the ancestors", () => {
    const t = table(makeLayer("A"), child("B", "A"), child("C", "B"));
    expect(layerChain(t.byId.get("C")!, t.lookup).map((l) => l.id)).toEqual(["C", "B", "A"]);
  });

  it("stops at a DANGLING parent rather than throwing", () => {
    // The one thing that must not happen when a file is slightly wrong is that
    // the drawing refuses to open.
    const t = table(child("Orphan", "Missing"));
    expect(layerChain(t.byId.get("Orphan")!, t.lookup).map((l) => l.id)).toEqual(["Orphan"]);
  });

  it("⚠ TERMINATES on a cycle, which a hand-edited file can contain", () => {
    // Nothing in the UI can build one — LAYER Parent refuses — but the FILE-LOAD
    // path replaces the layer table wholesale without that check. A walk that
    // hangs the app is a worse failure than a hierarchy that stops resolving.
    const a = child("A", "B");
    const b = child("B", "A");
    const t = table(a, b);
    const chain = layerChain(a, t.lookup);
    expect(chain.length).toBeLessThan(10);
    expect(chain.map((l) => l.id)).toEqual(["A", "B"]);
  });
});

describe("§7.1's four states, resolved through the hierarchy", () => {
  it("hides a child when its PARENT is off", () => {
    const t = table({ ...makeLayer("A"), on: false }, child("B", "A"));
    expect(layerVisible(t.byId.get("B")!, t.lookup)).toBe(false);
  });

  it("⚠ keeps OFF and FROZEN different, which §7.1's table requires", () => {
    // Both hide; only frozen also drops out of extents and regeneration.
    // Collapsing them here would make a child of a frozen parent merely hidden.
    const off = table({ ...makeLayer("A"), on: false }, child("B", "A"));
    expect(layerState(off.byId.get("B")!, off.lookup)).toMatchObject({
      on: false,
      frozen: false,
    });

    const frozen = table({ ...makeLayer("A"), frozen: true }, child("B", "A"));
    expect(layerState(frozen.byId.get("B")!, frozen.lookup)).toMatchObject({
      on: true,
      frozen: true,
    });
  });

  it("⚠ a child cannot ESCAPE by being on — the asymmetry IS the hierarchy", () => {
    // `on` needs every ancestor; `frozen`/`locked` need only one. If `on` were
    // "any ancestor on", a child would override its parent and the feature would
    // mean nothing.
    const t = table({ ...makeLayer("A"), on: false }, { ...child("B", "A"), on: true });
    expect(layerVisible(t.byId.get("B")!, t.lookup)).toBe(false);
  });

  it("LOCKS a child under a locked parent, but leaves it visible", () => {
    const t = table({ ...makeLayer("A"), locked: true }, child("B", "A"));
    expect(layerVisible(t.byId.get("B")!, t.lookup)).toBe(true);
    expect(layerSelectable(t.byId.get("B")!, t.lookup)).toBe(false);
  });

  it("carries PLOT down too, so a non-plotting parent takes its children off the sheet", () => {
    const t = table({ ...makeLayer("A"), plot: false }, child("B", "A"));
    expect(layerState(t.byId.get("B")!, t.lookup).plot).toBe(false);
  });

  it("reaches a GRANDCHILD, not just the first level", () => {
    // ⚠ Two levels, because with one "walk the chain" and "look at my parent"
    // are the same answer and a mutation could not be told apart.
    const t = table({ ...makeLayer("A"), frozen: true }, child("B", "A"), child("C", "B"));
    expect(layerVisible(t.byId.get("C")!, t.lookup)).toBe(false);
  });

  it("leaves a SIBLING alone", () => {
    const t = table({ ...makeLayer("A"), frozen: true }, child("B", "A"), makeLayer("Z"));
    expect(layerVisible(t.byId.get("Z")!, t.lookup)).toBe(true);
  });

  it("answers exactly as before when given NO lookup", () => {
    // Every caller that predates the hierarchy keeps its meaning.
    const l = { ...makeLayer("A"), frozen: true };
    expect(layerVisible(l)).toBe(false);
    expect(layerVisible({ ...makeLayer("B"), parent: "A" })).toBe(true);
  });
});

describe("wouldCycle — refused before the edit", () => {
  it("refuses a layer as its own parent", () => {
    const t = table(makeLayer("A"));
    expect(wouldCycle("A", "A", t.lookup)).toBe(true);
  });

  it("refuses a parent that is already a DESCENDANT", () => {
    const t = table(makeLayer("A"), child("B", "A"), child("C", "B"));
    // Making A a child of C would close the loop A → C → B → A.
    expect(wouldCycle("A", "C", t.lookup)).toBe(true);
  });

  it("allows an ordinary re-parent", () => {
    const t = table(makeLayer("A"), makeLayer("B"), child("C", "A"));
    expect(wouldCycle("C", "B", t.lookup)).toBe(false);
  });
});

describe("what the DRAWING does with it", () => {
  const on = (d: Drawing, id: string, e: Partial<Entity> = {}) => {
    const ent = {
      id: `e-${id}`,
      layerId: id,
      ...DEFAULT_APPEARANCE,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 1, y: 1 },
      ...e,
    } as Entity;
    d.add(ent);
    return ent;
  };

  it("hides an entity whose layer's PARENT is frozen", () => {
    const d = new Drawing("d", "D");
    d.setLayers([...d.layers(), { ...makeLayer("Shell"), frozen: true }, child("Walls", "Shell")]);
    const e = on(d, "Walls");
    expect(d.visible(e)).toBe(false);
  });

  it("refuses to SELECT an entity whose layer's parent is locked", () => {
    const d = new Drawing("d", "D");
    d.setLayers([...d.layers(), { ...makeLayer("Shell"), locked: true }, child("Walls", "Shell")]);
    const e = on(d, "Walls");
    expect(d.visible(e)).toBe(true);
    expect(d.selectable(e)).toBe(false);
  });

  it("leaves an entity on an unrelated layer alone", () => {
    const d = new Drawing("d", "D");
    d.setLayers([
      ...d.layers(),
      { ...makeLayer("Shell"), frozen: true },
      child("Walls", "Shell"),
      makeLayer("Notes"),
    ]);
    expect(d.visible(on(d, "Notes"))).toBe(true);
  });
});

describe("RENAME migrates the children — the name IS the id", () => {
  it("⚠ re-points a child at its parent's new name", async () => {
    // §14 gap 12's reasoning, applied to a reference it did not know about: the
    // name is the id, so renaming a parent changes what its children point at.
    // A child left pointing at a name that no longer exists silently becomes a
    // TOP-LEVEL layer — invisible until someone freezes the parent and nothing
    // hides, which is the most destructive thing a rename could do here.
    const { RenameLayerCommand } = await import("../commands/renameCommands");
    const d = new Drawing("d", "D");
    d.setLayers([...d.layers(), { ...makeLayer("Shell"), frozen: true }, child("Walls", "Shell")]);

    new RenameLayerCommand(d, "Shell", "Envelope").do();

    expect(d.layer("Walls")?.parent).toBe("Envelope");
    // And the hierarchy still resolves — the claim the migration exists for.
    expect(layerVisible(d.layer("Walls")!, (id) => d.layer(id))).toBe(false);
  });

  it("leaves an unrelated layer's parent alone", async () => {
    const { RenameLayerCommand } = await import("../commands/renameCommands");
    const d = new Drawing("d", "D");
    d.setLayers([
      ...d.layers(),
      makeLayer("Shell"),
      makeLayer("Other"),
      child("Walls", "Other"),
    ]);
    new RenameLayerCommand(d, "Shell", "Envelope").do();
    expect(d.layer("Walls")?.parent).toBe("Other");
  });
});

/**
 * ⚠ **A SOURCE SWEEP, because a third resolution point would be SILENT.**
 * `layerVisible` and `layerSelectable` both take an OPTIONAL lookup — optional so
 * that every caller predating the hierarchy keeps its meaning — and the cost of
 * that is that forgetting it compiles. A site that resolves an entity's
 * visibility without the lookup hides nothing when a parent is frozen: no error,
 * no wrong layer, just a hierarchy that does not work on that one surface.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("every entity-visibility site passes the lookup", () => {
  it("has no bare `layerVisible(l)` / `layerSelectable(l)` in the engine", () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const [path, src] of Object.entries(SOURCES)) {
      if (path.includes(".test.")) continue;
      // `layer.ts` DEFINES them; the panel asks about one layer's own switches
      // rather than about an entity, which is a different question.
      if (/(^|\/)layer\.ts$/.test(path)) continue;
      if (path.includes("FilterPanel")) continue;
      for (const m of src.matchAll(/layer(?:Visible|Selectable)\(([^)]*)\)/g)) {
        seen++;
        if (!m[1].includes(",")) offenders.push(`${path}: ${m[0]}`);
      }
    }
    // Vacuity guard: if this stops matching it reads as "no offenders".
    expect(seen, "the sweep matched no call sites — it has stopped working").toBeGreaterThanOrEqual(2);
    expect(offenders).toEqual([]);
  });
});
