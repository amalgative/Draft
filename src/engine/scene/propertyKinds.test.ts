import { describe, expect, it } from "vitest";
import { makeText, makeLine, DEFAULT_APPEARANCE, type Entity, type TextEntity } from "./entity";
import { makeDimensionFields } from "./dimension";
import { makeHatchFields } from "./hatch";
import { editableFields, fieldNamed, type Field } from "./properties";

/**
 * §14 gap 8's palette, once `Field` stopped being numeric-only.
 *
 * The widening is the point: a palette that can only edit numbers cannot be
 * "the edit surface for everything in §7 and §8" as gap 8 says it is. Two notes
 * had already stopped there and said so — §8.2's mask ("no Properties row,
 * because `Field` is numeric only") and §12's per-entity plot style. This file
 * tests the union rather than any one row: that every kind is well-formed, that
 * a value outside a named set is refused, and that a toggle stores SPARSELY.
 */
const text = (over: Partial<TextEntity> = {}): TextEntity => ({
  ...makeText("t1", { x: 0, y: 0 }, "ROOM 1", 2.5, "0"),
  ...over,
});

const dimension = (): Entity =>
  ({
    id: "d1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 1 }),
  }) as Entity;

const hatch = (patternName = "ANSI31"): Entity =>
  ({
    id: "h1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]], { patternName }),
  }) as Entity;

/** Everything that has any row at all, for the sweep below. */
const SAMPLES: Entity[] = [
  makeLine("l", { x: 0, y: 0 }, { x: 1, y: 1 }, "0"),
  text(),
  dimension(),
  hatch(),
  hatch("SOLID"),
];

describe("every row is well-formed for its kind", () => {
  it("declares a kind the panel knows how to render", () => {
    // The guard that makes the sweep below mean something, and the one every
    // gate in this project has needed: a sample list that stopped producing
    // rows would make each case pass for nothing.
    const all = SAMPLES.flatMap((e) => editableFields(e));
    expect(all.length).toBeGreaterThan(10);
    for (const f of all) {
      expect(["number", "choice", "toggle"], f.label).toContain(f.kind);
    }
  });

  it("reads back the type its kind promises", () => {
    // A row whose `get` returned a string while calling itself a number is
    // exactly what the union exists to stop, and nothing else would catch it —
    // the panel would render `NaN` and the command would round a name.
    for (const e of SAMPLES) {
      for (const f of editableFields(e)) {
        const v = (f as { get: (x: Entity) => unknown }).get(e);
        if (f.kind === "number") expect(typeof v, f.label).toBe("number");
        if (f.kind === "choice") expect(typeof v, f.label).toBe("string");
        if (f.kind === "toggle") expect(typeof v, f.label).toBe("boolean");
      }
    }
  });

  it("gives every CHOICE a current value that is in its own list", () => {
    // A dropdown open on a value it does not offer shows blank, and the first
    // edit silently changes a property the drafter never touched.
    for (const e of SAMPLES) {
      for (const f of editableFields(e)) {
        if (f.kind !== "choice") continue;
        expect(f.options.map((o) => o.value), f.label).toContain(f.get(e));
      }
    }
  });

  it("labels every choice option, and never with an empty string", () => {
    for (const e of SAMPLES) {
      for (const f of editableFields(e)) {
        if (f.kind !== "choice") continue;
        expect(f.options.length, f.label).toBeGreaterThan(1);
        for (const o of f.options) expect(o.label.length, `${f.label}/${o.value}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("§8.2's background mask, the row the union was widened for", () => {
  it("is offered on TEXT and on DIMENSIONS — both halves of §8.2's sentence", () => {
    expect(fieldNamed(text(), "Background mask", "toggle")).toBeTruthy();
    expect(fieldNamed(dimension(), "Background mask", "toggle")).toBeTruthy();
  });

  it("is NOT offered on geometry, which is the thing a mask hides", () => {
    const labels = editableFields(makeLine("l", { x: 0, y: 0 }, { x: 1, y: 0 }, "0")).map(
      (f) => f.label,
    );
    expect(labels).not.toContain("Background mask");
  });

  it("reads OFF when the field is absent, rather than undefined", () => {
    expect(fieldNamed(text(), "Background mask", "toggle").get(text())).toBe(false);
    expect(fieldNamed(text(), "Background mask", "toggle").get(text({ background: true }))).toBe(
      true,
    );
  });

  it("REMOVES the field when switched off, rather than storing false", () => {
    // The same rule TEXTMASK follows and `elevation` and `normal` before it: a
    // drawing that has masked and unmasked must read identically to one that
    // never masked. `toEqual` cannot see this — it treats a key set to undefined
    // as absent — so the assertion is on the KEYS.
    const f = fieldNamed(text(), "Background mask", "toggle");
    const on = f.set(text(), true)!;
    expect((on as TextEntity).background).toBe(true);
    const off = f.set(on, false)! as unknown as Record<string, unknown>;
    expect("background" in off && off.background !== undefined).toBe(false);
  });
});

describe("a named set is the whole of what the property may be", () => {
  it("refuses a value outside the list rather than storing it", () => {
    const pattern = fieldNamed(hatch(), "Pattern", "choice");
    expect(pattern.set(hatch(), "NOT-A-PATTERN")).toBeNull();
  });

  it("keeps the stored key and the drafter's word APART", () => {
    // §7.6 stores `"outer"`; the word on screen is `Outer`. A row that showed
    // the stored form would be the file format leaking into the palette, and
    // one that stored the label would break every reader of the field.
    const islands = fieldNamed(hatch(), "Islands", "choice");
    const shown = islands.options.map((o) => o.label);
    const stored = islands.options.map((o) => o.value);
    expect(shown).toEqual(["Normal", "Outer", "Ignore"]);
    expect(stored).toEqual(["normal", "outer", "ignore"]);
  });
});

describe("fieldNamed", () => {
  it("throws for a property the entity does not have", () => {
    expect(() => fieldNamed(text(), "Radius", "number")).toThrow(/no editable property "Radius"/);
  });

  it("throws when the KIND is wrong, which is the whole reason it exists", () => {
    // A caller that asked for the mask as a number would otherwise get a cast
    // and a runtime surprise; this is the check the union was widened to get.
    expect(() => fieldNamed(text(), "Background mask", "number")).toThrow(
      /is a toggle, not a number/,
    );
  });

  it("returns the row narrowed, so its setter takes the right type", () => {
    const height: Extract<Field, { kind: "number" }> = fieldNamed(text(), "Height", "number");
    expect((height.set(text(), 5) as TextEntity).height).toBe(5);
  });
});
