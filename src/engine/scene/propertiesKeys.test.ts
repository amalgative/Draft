import { afterEach, describe, expect, it } from "vitest";
import { dimOverrideFields, editableFields, type ChoiceOption, type Field } from "./properties";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  makeText,
  type Entity,
  type EntityType,
  type SolidEntity,
} from "./entity";
import { makeDimensionFields } from "./dimension";
import { makeHatchFields } from "./hatch";
import { makeBlockRefFields } from "./block";
import { makeViewportFields } from "./layout";
import type { SolidPrimitive } from "./solid";
import type { ArrayParams } from "./arrayEntity";
import { defaultDimStyles } from "./dimStyle";
import { CATALOG } from "../../i18n/catalog";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";

/**
 * ⚠⚠ **EVERY ROW A DRAFTER CAN REACH CARRIES A KEY, AND THE KEY SAYS WHAT THE
 * LABEL SAYS — measured at RUNTIME, over every entity type.**
 *
 * The handoff that specified this slice counted **48** labels, from
 * `grep 'label: "'`. The real surface is **85 distinct strings**, because that
 * grep cannot see a POSITIONAL argument — `coord("Center X", …)`,
 * `on("Radius", …)`, `numberRow("Text gap", …)` are 65 of the 93 sites — and
 * `"Spacing"` hides inside a ternary, the shape that has now defeated a
 * detector in this repo three times.
 *
 * > **So this counts nothing from the source text.** It builds one sample of
 * > every entity type, every solid primitive and every array rule, asks
 * > `editableFields` what it offers, and checks the answer. A label added in a
 * > fourth spelling is caught because it is RENDERED, not because a regex
 * > learned about it.
 *
 * ## The four things it holds
 *
 * 1. **Every field has a `labelKey`** naming a key the catalogue has.
 * 2. ⚠⚠ **`t(labelKey)` in `en-US` EQUALS `label`.** The important one. It is
 *    assert-before-write made permanent: on 2026-08-22 two strings were keyed
 *    from a TRUNCATED printout, and the catalogue quietly held a shortened
 *    version of what the code said. A key whose canonical text has drifted from
 *    the label beside it is a drafter reading one word and typing another —
 *    and here the label IS the typed keyword, so drift is a broken macro.
 * 3. **Every key says something different in French**, with the cognates named.
 *    Without this the slice could be "complete" with 85 keys nobody translated:
 *    `coverage()` would read 1 and the screen would still be English.
 * 4. **Every option is keyed unless it is DRAWING DATA**, and which lists those
 *    are is pinned by name rather than left as a silent absence.
 *
 * ## ⚠ What it cannot see
 *
 * - **Whether the French is any GOOD**, or whether it fits the 90px label
 *   column. That needs the rendered panel — rule 4 in `t.ts` — and is why a
 *   drive is budgeted per slice.
 * - **A row behind a condition no sample reaches.** The samples reach every
 *   branch that exists today, and the pinned row COUNTS below are what stop a
 *   new conditional row landing unreached.
 */
afterEach(resetLanguageSource);

const pt = (x: number, y: number) => ({ x, y });
const base = { layerId: "0", ...DEFAULT_APPEARANCE };

const solidWith = (primitive: SolidPrimitive): SolidEntity =>
  ({ id: "S", type: "solid", ...base, at: pt(0, 0), rotation: 0, primitive }) as SolidEntity;

const arrayWith = (params: ArrayParams): Entity =>
  ({
    id: "A",
    type: "array",
    ...base,
    at: pt(0, 0),
    sourceIds: ["x"],
    params,
    placements: [],
  }) as unknown as Entity;

const tagged = (): Entity =>
  ({ ...makeText("T", pt(0, 0), "ROOM", 2.5, "0"), tag: "ROOM" }) as Entity;

const dimension = (): Entity =>
  ({
    id: "D",
    ...base,
    ...makeDimensionFields("linear", pt(0, 0), pt(5, 0), pt(0, 1)),
  }) as Entity;

const hatch = (patternName: string): Entity =>
  ({
    id: "H",
    ...base,
    ...makeHatchFields([], [[pt(0, 0), pt(1, 0), pt(1, 1)]], { patternName }),
  }) as Entity;

/**
 * One sample per branch, with the row count PINNED.
 *
 * ⚠ The count is what stops a conditional row being added where no sample
 * reaches it — the row would carry a key nobody checked, which is precisely how
 * a migration comes to be called complete.
 */
interface Sample {
  readonly name: string;
  readonly entity: Entity;
  /** `dimOverrideFields` is a second table on the same union — sampled too. */
  readonly extra?: readonly Field[];
  readonly rows: number;
}

const dimStyles = [{ id: "s1", name: "Standard" }];

const SAMPLES: readonly Sample[] = [
  { name: "line", entity: makeLine("L", pt(0, 0), pt(1, 1), "0"), rows: 4 },
  { name: "point", entity: makePoint("P", pt(0, 0), "0"), rows: 2 },
  { name: "circle", entity: makeCircle("C", pt(0, 0), 10, "0"), rows: 3 },
  {
    name: "arc",
    entity: makeArc("R", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: 1 }, "0"),
    rows: 5,
  },
  {
    name: "ellipse (closed)",
    entity: makeEllipse("E", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0"),
    rows: 5,
  },
  {
    // ⚠ The ARC ellipse, for the two angle rows that a closed one deliberately
    // does not offer. Without it those two labels are never built.
    name: "ellipse (arc)",
    entity: makeEllipse(
      "E2",
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: 1 },
      "0",
    ),
    rows: 7,
  },
  { name: "spline", entity: makeSpline("S", { points: [pt(0, 0), pt(1, 1)], closed: false }, "0"), rows: 0 },
  { name: "xline", entity: { id: "X", type: "xline", ...base, at: pt(0, 0), dir: pt(1, 0) } as Entity, rows: 3 },
  { name: "polyline", entity: makePolyline("PL", [{ ...pt(0, 0), bulge: 0 }, { ...pt(1, 0), bulge: 0 }], false, "0"), rows: 0 },
  { name: "text", entity: makeText("T0", pt(0, 0), "hi", 2.5, "0"), rows: 5 },
  // ⚠ A text with a TAG, for §7.4's two attribute rows — the only choice row on
  // a text, and one of only two keyed option lists a drafter can reach.
  { name: "text (attribute)", entity: tagged(), rows: 7 },
    {
    // ⚠ 1 own row (§8.2's mask) + 19 from `dimOverrideFields`, which is a
    // SECOND table over the same union and the one the panel renders beneath.
    name: "dimension",
    entity: dimension(),
    rows: 20,
    extra: dimOverrideFields(defaultDimStyles()[0], dimStyles),
  },
  {
    name: "blockref",
    entity: { id: "B", ...base, ...makeBlockRefFields("d1", pt(0, 0)) } as Entity,
    rows: 0,
  },
  { name: "hatch (lines)", entity: hatch("ANSI31"), rows: 6 },
  // ⚠ A SOLID fill offers only the two rows that are not about line families.
  { name: "hatch (solid)", entity: hatch("SOLID"), rows: 2 },
  {
    name: "viewport",
    entity: { id: "V", ...base, ...makeViewportFields(pt(0, 0), 10, 10) } as Entity,
    // ⚠ 0 -> 7 on 2026-10-06 (the Sheet panel): scale, locked, on, centre and size.
    rows: 7,
  },
  {
    name: "table",
    entity: {
      id: "TB",
      ...base,
      type: "table",
      at: pt(0, 0),
      rotation: 0,
      styleId: "s1",
      colWidths: [10],
      rowHeights: [5],
      cells: [["a"]],
      hasTitle: true,
      hasHeader: true,
    } as Entity,
    rows: 5,
  },
  // Every §16.10 primitive, because each contributes its own labels.
  { name: "solid box", entity: solidWith({ kind: "box", length: 2, width: 2, height: 2 }), rows: 6 },
  { name: "solid wedge", entity: solidWith({ kind: "wedge", length: 2, width: 2, height: 2 }), rows: 6 },
  { name: "solid cylinder", entity: solidWith({ kind: "cylinder", radius: 1, height: 2 }), rows: 5 },
  {
    name: "solid cone",
    entity: solidWith({ kind: "cone", radius: 1, topRadius: 0, height: 2 }),
    rows: 6,
  },
  {
    name: "solid pyramid",
    entity: solidWith({ kind: "pyramid", sides: 4, radius: 1, topRadius: 0, height: 2 }),
    rows: 7,
  },
  { name: "solid sphere", entity: solidWith({ kind: "sphere", radius: 1 }), rows: 4 },
  { name: "solid torus", entity: solidWith({ kind: "torus", radius: 2, tubeRadius: 0.5 }), rows: 5 },
  {
    name: "solid extrusion",
    entity: solidWith({ kind: "extrusion", sourceId: "x", loop: [], height: 2 } as unknown as SolidPrimitive),
    rows: 5,
  },
  {
    name: "solid sweep",
    entity: solidWith({ kind: "sweep", profileId: "p", pathId: "q" } as unknown as SolidPrimitive),
    rows: 5,
  },
  // Every §6.10 array rule, including both halves of the path rule's ternary —
  // which is where `"Spacing"` lives and where every source sweep lost it.
  {
    name: "array rectangular",
    entity: arrayWith({ kind: "rectangular", columns: 2, rows: 2, columnSpacing: 1, rowSpacing: 1, angle: 0 }),
    rows: 7,
  },
  {
    name: "array polar",
    entity: arrayWith({ kind: "polar", centre: pt(0, 0), count: 6, fill: Math.PI, rotateItems: true }),
    rows: 4,
  },
  {
    name: "array path (divide)",
    entity: arrayWith({ kind: "path", pathId: "p", rule: { kind: "divide", count: 4 }, align: true }),
    rows: 3,
  },
  {
    // ⚠⚠ The other arm of the ternary. `"Spacing"` exists ONLY here.
    name: "array path (measure)",
    entity: arrayWith({ kind: "path", pathId: "p", rule: { kind: "measure", spacing: 2 }, align: true }),
    rows: 3,
  },
];

const allFields = (): { where: string; field: Field }[] =>
  SAMPLES.flatMap((s) => [
    ...editableFields(s.entity).map((field) => ({ where: s.name, field })),
    ...(s.extra ?? []).map((field) => ({ where: `${s.name} (overrides)`, field })),
  ]);

describe("⚠⚠ every Properties row carries a key, over every entity type", () => {
  it("covers something — the sweep really produced rows, from more than one sample", () => {
    // The guard every gate in this repo has needed. A sample list that stopped
    // producing rows would make each case below pass for nothing at all.
    const rows = allFields();
    expect(rows.length).toBeGreaterThan(100);
    expect(new Set(rows.map((r) => r.where)).size).toBeGreaterThan(20);
    // And the distinct LABELS, which is the number the handoff got wrong.
    // ⚠ 66 -> 68 on 2026-10-06: a viewport's `Locked` and `On` (the Sheet
    // panel). Its Scale, Center X/Y, Width and Height reuse labels already here.
    expect(new Set(rows.map((r) => r.field.label)).size).toBe(68);
  });

  it("every field has a labelKey, and it names a key the catalogue HAS", () => {
    const missing = allFields()
      .filter(({ field }) => !field.labelKey || !(field.labelKey in CATALOG))
      .map(({ where, field }) => `${where}: "${field.label}" → ${field.labelKey}`);
    expect(missing, "these rows point at a key that does not exist").toEqual([]);
  });

  it("⚠⚠ the CANONICAL text of every key equals the label beside it", () => {
    setLanguageSource(() => "en-US");
    const drifted = allFields()
      .filter(({ field }) => t(field.labelKey) !== field.label)
      .map(
        ({ where, field }) =>
          `${where}: label "${field.label}" vs ${field.labelKey} "${t(field.labelKey)}"`,
      );
    expect(drifted, "the catalogue and the label have drifted apart").toEqual([]);
  });

  it("⚠ and every one of them says something DIFFERENT in French", () => {
    setLanguageSource(() => "fr-FR");
    const untranslated = allFields()
      .filter(({ field }) => t(field.labelKey) === field.label)
      .map(({ field }) => field.labelKey);
    // ⚠ Four genuine COGNATES — the same word in French, exactly as
    // *Quadrant* and *Intersection* are among the snap names. Naming them is
    // what stops "identical" being a hiding place for "nobody wrote it".
    expect([...new Set(untranslated)].sort()).toEqual([
      "prop.angle",
      "prop.rotation",
      "prop.x",
      "prop.y",
    ]);
  });
});

/**
 * ⚠⚠ **An option with no key is a DECISION, and this is where it is written
 * down.** `ChoiceOption.labelKey` is optional because two lists are drawing
 * data: `STANDARD_PATTERNS`' hatch names and the drawing's own text style
 * names. Translating either would rename a thing the file stores.
 *
 * Held from both sides, so a new keyless list fails here rather than rendering
 * English for ever.
 */
describe("⚠⚠ a keyless option is drawing DATA, and only these two lists are", () => {
  const choiceRows = () =>
    allFields().filter(
      (r): r is { where: string; field: Extract<Field, { kind: "choice" }> } =>
        r.field.kind === "choice",
    );

  it("covers something — there really are choice rows, with options in them", () => {
    expect(choiceRows().length).toBeGreaterThan(4);
    expect(choiceRows().flatMap((r) => r.field.options).length).toBeGreaterThan(20);
  });

  it("the rows whose options carry NO key are exactly Pattern and Text style", () => {
    const keyless = choiceRows()
      .filter((r) => r.field.options.some((o: ChoiceOption) => !o.labelKey))
      .map((r) => r.field.label);
    expect([...new Set(keyless)].sort()).toEqual(["Pattern", "Text style"]);
  });

  it("⚠⚠ every OTHER option's key exists, matches its label, and translates", () => {
    const DATA_ROWS = ["Pattern", "Text style"];
    // ⚠ *Constant* and *Normal* are genuine cognates — the same word in French.
    const COGNATES = ["Constant", "Normal"];
    const bad: string[] = [];
    for (const r of choiceRows()) {
      if (DATA_ROWS.includes(r.field.label)) continue;
      for (const o of r.field.options) {
        if (!o.labelKey || !(o.labelKey in CATALOG)) {
          bad.push(`${r.field.label}: "${o.label}" has no key in the catalogue`);
          continue;
        }
        // The label a drafter TYPES must be exactly the canonical text: the
        // option label IS the choice prompt's keyword and its `<default>`.
        setLanguageSource(() => "en-US");
        if (t(o.labelKey) !== o.label) bad.push(`${r.field.label}: "${o.label}" ≠ "${t(o.labelKey)}"`);
        setLanguageSource(() => "fr-FR");
        if (t(o.labelKey) === o.label && !COGNATES.includes(o.label)) {
          bad.push(`${r.field.label}: ${o.labelKey} is untranslated`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

/**
 * ⚠ The placeholder split — the third population in this file, and the one the
 * handoff did not mention at all.
 */
describe("⚠ a text row's placeholder is keyed only where it is PROSE", () => {
  const textRows = () =>
    allFields().filter(
      (r): r is { where: string; field: Extract<Field, { kind: "text" }> } => r.field.kind === "text",
    );

  it("covers something", () => {
    expect(textRows().length).toBeGreaterThan(4);
  });

  it("⚠⚠ `ByLayer` and `Drawing` stay CANONICAL — they are typed back in", () => {
    // `byLayerRow.set` accepts "bylayer" and the decimal-places row accepts
    // "drawing", case-insensitively. A translated placeholder would advertise a
    // word the box then refuses.
    const typedBack = textRows().filter(
      (r) => r.field.placeholder === "ByLayer" || r.field.placeholder === "Drawing",
    );
    expect(typedBack.length).toBeGreaterThan(3);
    expect(
      typedBack.filter((r) => r.field.placeholderKey).map((r) => r.field.label),
      "these placeholders are typed vocabulary and must not be keyed",
    ).toEqual([]);
  });

  it("⚠ and `none`, which nothing accepts, IS keyed", () => {
    setLanguageSource(() => "fr-FR");
    const affixes = textRows().filter((r) => r.field.placeholder === "none");
    expect(affixes.map((r) => r.field.label).sort()).toEqual(["Prefix", "Suffix"]);
    for (const r of affixes) {
      expect(r.field.placeholderKey).toBe("prop.placeholder.none");
      expect(t(r.field.placeholderKey!)).toBe("aucun");
    }
  });
});

describe("⚠ the samples reach every branch, so an unreached row cannot hide", () => {
  it.each(SAMPLES.map((s) => [s.name, s.rows] as const))("%s offers %i rows", (name, rows) => {
    const s = SAMPLES.find((x) => x.name === name)!;
    const n = editableFields(s.entity).length + (s.extra?.length ?? 0);
    expect(n, `${name}'s row count moved — a row was added or a branch stopped being reached`).toBe(
      rows,
    );
  });

  it("⚠ and the whole entity union is sampled, not just the types with rows", () => {
    // A type added to `Entity` with rows and no sample would be invisible above.
    const sampled = new Set(SAMPLES.map((s) => s.entity.type));
    const ALL: EntityType[] = [
      "line", "point", "circle", "arc", "ellipse", "spline", "xline", "polyline",
      "text", "dimension", "blockref", "hatch", "viewport", "solid", "array", "table",
    ];
    expect(ALL.filter((k) => !sampled.has(k)), "these entity types have no sample").toEqual([]);
  });

  it("⚠ `Spacing` exists on ONE arm of ONE ternary, and the samples reach it", () => {
    // Written as its own case because this is the label every source sweep of
    // this file has lost, including the one that produced the count of 48.
    const labels = allFields().map((r) => r.field.label);
    expect(labels).toContain("Spacing");
    expect(labels).toContain("Items");
  });
});
