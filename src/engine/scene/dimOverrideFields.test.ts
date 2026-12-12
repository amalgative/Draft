import { describe, expect, it } from "vitest";
import { dimOverrideFields, editableFields, type Field, type EditableField } from "./properties";
import { defaultDimStyles, withOverride, type DimStyle } from "./dimStyle";
import { makeDimensionFields } from "./dimension";
import { DEFAULT_APPEARANCE, type DimensionEntity, type Entity } from "./entity";

/**
 * §8.3's entity overrides as palette rows, and the sparseness rule under them.
 *
 * ⚠ **`DIMOVERRIDE` shipped as a command with NO palette rows**, recorded as a
 * bounded gap: `Field` was number, choice and toggle, and four of §8.3's
 * properties are strings. `TextField` closed it, and these rows are what it was
 * added for — a kind with no consumer would be the mechanism-with-no-route this
 * project keeps finding.
 */
const SHIPPED = defaultDimStyles()[0];
const TEXT_STYLES = [
  { id: "Standard", name: "Standard" },
  { id: "Notes", name: "Notes" },
];

function dim(overrides?: DimensionEntity["overrides"]): DimensionEntity {
  const fields = makeDimensionFields("linear", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 });
  const e: DimensionEntity = {
    id: "d",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: 10,
  };
  return overrides ? { ...e, overrides } : e;
}

const rows = (style: DimStyle = SHIPPED): EditableField[] => dimOverrideFields(style, TEXT_STYLES) as EditableField[];
const row = (label: string) => {
  const f = rows().find((r) => r.label === label);
  expect(f, `no row labelled "${label}"`).toBeTruthy();
  return f!;
};

/** Apply a row's setter and hand back the dimension. */
// ⚠ `EditableField`: `dimOverrideFields` returns none that are read-only, and
// declaring it here is what lets the `set` chain below narrow by elimination.
function set(f: EditableField, e: Entity, v: string | number | boolean): DimensionEntity | null {
  const next =
    f.kind === "number"
      ? f.set(e, v as number)
      : f.kind === "choice" || f.kind === "text"
        ? f.set(e, v as string)
        : f.set(e, v as boolean);
  return next as DimensionEntity | null;
}

describe("withOverride — the rule both surfaces share", () => {
  it("SETS a value that differs from the style", () => {
    expect(withOverride(undefined, "arrowSize", 9, SHIPPED.arrowSize)).toEqual({ arrowSize: 9 });
  });

  it("⚠ REMOVES one equal to the style, rather than freezing the field", () => {
    // An override equal to its style is not an override — it is a copy that has
    // stopped following, and it draws identically today while silently ignoring
    // every later style edit. That is what §8.3's "remaining a member" forbids.
    expect(withOverride({ arrowSize: 9 }, "arrowSize", SHIPPED.arrowSize, SHIPPED.arrowSize))
      .toBeUndefined();
  });

  it("leaves the OTHER overrides alone when it removes one", () => {
    // ⚠ Two keys, because with one the "remove the key" and "drop the whole
    // patch" behaviours are the same outcome and a mutation could not be told
    // apart by the test above.
    const out = withOverride(
      { arrowSize: 9, textHeight: 4 },
      "arrowSize",
      SHIPPED.arrowSize,
      SHIPPED.arrowSize,
    );
    expect(out).toEqual({ textHeight: 4 });
  });

  it("drops the patch ENTIRELY when it empties, so it round-trips as absent", () => {
    // A dimension that has been un-overridden must be the same object as one that
    // never was, or the file grows a `{}` that means nothing.
    expect(withOverride({ arrowSize: 9 }, "arrowSize", SHIPPED.arrowSize, SHIPPED.arrowSize))
      .toBeUndefined();
  });

  it("distinguishes null from a value, because §8.3's null means 'follow'", () => {
    expect(SHIPPED.decimalPlaces).toBeNull();
    // Setting 0 on a style whose value is null IS an override.
    expect(withOverride(undefined, "decimalPlaces", 0, null)).toEqual({ decimalPlaces: 0 });
    // Setting null on the same style is not.
    expect(withOverride({ decimalPlaces: 0 }, "decimalPlaces", null, null)).toBeUndefined();
  });
});

describe("the rows read what the dimension DRAWS with", () => {
  it("shows the style's value when nothing is overridden", () => {
    const f = row("Arrow size");
    expect(f.kind).toBe("number");
    expect((f as { get: (e: Entity) => number }).get(dim())).toBe(SHIPPED.arrowSize);
  });

  it("shows the OVERRIDE once there is one, not the style's value", () => {
    const f = row("Arrow size") as Extract<Field, { kind: "number" }>;
    expect(f.get(dim({ arrowSize: 9 }))).toBe(9);
    expect(f.get(dim({ arrowSize: 9 }))).not.toBe(SHIPPED.arrowSize);
  });
});

describe("writing a row", () => {
  it("detaches ONE property and leaves its neighbours attached", () => {
    const out = set(row("Arrow size"), dim(), 9)!;
    expect(out.overrides).toEqual({ arrowSize: 9 });
    // ⚠ Its neighbour in the same group is untouched — a row writing the whole
    // style would pass an "arrowSize is 9" check and fail this one.
    expect(out.overrides?.centerMarkSize).toBeUndefined();
  });

  it("⚠ RE-ATTACHES when set back to the style's value", () => {
    const detached = set(row("Arrow size"), dim(), 9)!;
    const reattached = set(row("Arrow size"), detached, SHIPPED.arrowSize)!;
    expect(reattached.overrides).toBeUndefined();
  });

  it("REFUSES a value the drawing cannot hold, and refuses it as null", () => {
    // The palette's contract: null means "not expressible" and the box reverts.
    expect(set(row("Text height"), dim(), 0)).toBeNull();
    expect(set(row("Text height"), dim(), -3)).toBeNull();
    // And zero IS allowed where zero means something — a centre mark of none.
    expect(set(row("Center mark"), dim(), 0)).not.toBeNull();
  });
});

describe("the TEXT rows — the four the union could not express", () => {
  it("takes a color, and ByLayer or blank means null", () => {
    const f = row("Line color") as Extract<Field, { kind: "text" }>;
    expect(f.kind).toBe("text");
    expect(f.set(dim(), "#ff0000")).toMatchObject({ overrides: { lineColor: "#ff0000" } });
    // Bare hex gains its hash, as every other colour surface accepts.
    expect(f.set(dim(), "00ff00")).toMatchObject({ overrides: { lineColor: "#00ff00" } });
    // ⚠ Back to ByLayer is back to the STYLE's value, so the override goes.
    expect(SHIPPED.lineColor).toBeNull();
    expect((f.set(dim({ lineColor: "#ff0000" }), "ByLayer") as DimensionEntity).overrides)
      .toBeUndefined();
    expect((f.set(dim({ lineColor: "#ff0000" }), "") as DimensionEntity).overrides)
      .toBeUndefined();
  });

  it("refuses a color that is not one", () => {
    const f = row("Line color") as Extract<Field, { kind: "text" }>;
    expect(f.set(dim(), "reddish")).toBeNull();
    expect(f.set(dim(), "#ff00")).toBeNull();
  });

  it("takes a lineweight as a NUMBER, and ByLayer as null", () => {
    // ⚠ The same control as the colour row and a different parse — which is the
    // point of `TextField`: the panel renders a box, the FIELD decides meaning.
    const f = row("Line weight") as Extract<Field, { kind: "text" }>;
    expect(f.set(dim(), "0.35")).toMatchObject({ overrides: { lineweight: 0.35 } });
    expect(f.set(dim(), "-1")).toBeNull();
    expect((f.set(dim({ lineweight: 0.35 }), "ByLayer") as DimensionEntity).overrides)
      .toBeUndefined();
  });

  it("takes §8.7's prefix and suffix, where EMPTY is an ordinary value", () => {
    const pre = row("Prefix") as Extract<Field, { kind: "text" }>;
    expect(pre.set(dim(), "R")).toMatchObject({ overrides: { prefix: "R" } });
    // The shipped prefix is "", so clearing it back re-attaches rather than
    // storing an empty string — and the placeholder is what says so on screen.
    expect(SHIPPED.prefix).toBe("");
    expect((pre.set(dim({ prefix: "R" }), "") as DimensionEntity).overrides).toBeUndefined();
    expect(pre.placeholder).toBe("none");
  });

  it("⚠ keeps 'follow the drawing' separable from ZERO decimal places", () => {
    const f = row("Decimal places") as Extract<Field, { kind: "text" }>;
    expect(f.set(dim(), "0")).toMatchObject({ overrides: { decimalPlaces: 0 } });
    expect((f.set(dim({ decimalPlaces: 0 }), "Drawing") as DimensionEntity).overrides)
      .toBeUndefined();
    expect((f.set(dim({ decimalPlaces: 0 }), "") as DimensionEntity).overrides).toBeUndefined();
    // And a fraction is not a count of places.
    expect(f.set(dim(), "2.5")).toBeNull();
  });
});

describe("the CHOICE rows", () => {
  it("offers the drawing's text styles rather than a fixed list", () => {
    const f = row("Text style") as Extract<Field, { kind: "choice" }>;
    expect(f.options.map((o) => o.label)).toEqual(["Standard", "Notes"]);
    expect(f.set(dim(), "Notes")).toMatchObject({ overrides: { textStyleId: "Notes" } });
    // A name that is not in the list is refused, as every choice row refuses.
    expect(f.set(dim(), "Nonesuch")).toBeNull();
  });

  it("reaches §8.3's justify, the property that had no field at all", () => {
    const f = row("Text justify") as Extract<Field, { kind: "choice" }>;
    expect(f.set(dim(), "at-first")).toMatchObject({ overrides: { textHorizontal: "at-first" } });
  });
});

describe("the row set as a whole", () => {
  it("covers every property §8.3 lists, with no duplicate labels", () => {
    // ⚠ The count is the claim: nineteen style properties, and `id`/`name` are
    // not among them. A row quietly dropped would otherwise be invisible.
    const all = rows();
    const labels = all.map((f) => f.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(all.length).toBe(19);
  });

  it("⚠ is NOT part of `editableFields`, and that is deliberate", () => {
    // `fieldNamed` addresses a property by name through `editableFields`, which
    // answers "what geometry does this entity own". An override is not the
    // dimension's own value — it is the STYLE's, detached — so it is a separate
    // function taking the style, and `editableFields` still offers a dimension
    // only §8.2's mask.
    //
    // The consequence to know: the command-line PROPERTIES surface, which walks
    // `editableFields`, does not reach these rows. §11.1 is satisfied by
    // `DIMOVERRIDE`, which reaches every one of them by typing.
    expect(editableFields(dim()).map((f) => f.label)).toEqual(["Background mask"]);
    expect(rows().some((f) => f.label === "Background mask")).toBe(false);
  });
});
