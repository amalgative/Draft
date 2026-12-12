import { describe, expect, it } from "vitest";
import {
  clampToRange,
  declaredParameters,
  exposedParameters,
  paramLabel,
  rangeProblem,
} from "./component";
import { componentParamFields } from "./properties";
import { componentGrips } from "./componentGrips";
import { applyComponentGrip, worldComponentGrips } from "./worldComponentGrips";
import { makeBlockRefFields, type BlockDefinition } from "./block";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "./entity";
import { pt } from "../geometry/vec";
import { doorComponent } from "./__fixtures__/doorComponent";
import { CATALOG } from "../../i18n/catalog";

/**
 * `.amsys` §3.1's first slice on a §17.6 component — `name`, `visible`,
 * `range` — and the owner's rule for a component that says nothing:
 * expose only number values by default (decided 2026-09-23).
 */

const ref = (over: Partial<BlockRefEntity> = {}): BlockRefEntity => ({
  id: "r1",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  ...makeBlockRefFields("Door", pt(0, 0)),
  ...over,
});

describe("⚠⚠ the owner's rule, for a component with NO presentation stored", () => {
  it("shows every NUMBER parameter and hides the Yes/No and the text", () => {
    const shown = exposedParameters(doorComponent()).map((p) => p.id);
    expect(shown).toEqual(["n0.value", "n1.value", "n2.value"]);
  });

  it("⚠ declares all five nonetheless — hidden is not undeclared", () => {
    // A hidden parameter still acts on the geometry and still keeps an
    // instance's override; only the surfaces stop showing it.
    expect(declaredParameters(doorComponent()).map((p) => [p.id, p.kind, p.visible])).toEqual([
      ["n0.value", "number", true],
      ["n1.value", "number", true],
      ["n2.value", "number", true],
      ["n6.on", "yes/no", false],
      ["n7.op", "text", false],
    ]);
  });

  it("every parameter is §3.1 `instance`-scoped, with its default carried", () => {
    const p = declaredParameters(doorComponent())[1];
    expect(p.scope).toBe("instance");
    expect(p.default).toBe(36);
  });
});

describe("what a stored presentation changes", () => {
  it("a stored `visible` overrides the rule in BOTH directions", () => {
    const def = doorComponent({
      paramSchema: { "n0.value": { visible: false }, "n6.on": { visible: true } },
    });
    expect(exposedParameters(def).map((p) => p.id)).toEqual(["n1.value", "n2.value", "n6.on"]);
  });

  it("a name replaces the derived label, trimmed", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { name: "  Width " } } });
    expect(paramLabel(declaredParameters(def)[1])).toBe("Width");
  });

  it("⚠ a blank name is no name", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { name: "   " } } });
    expect(declaredParameters(def)[1].name).toBeUndefined();
  });

  it("a range is carried on a number", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { range: { min: 24, max: 48 } } } });
    expect(declaredParameters(def)[1].range).toEqual({ min: 24, max: 48 });
  });

  it("⚠ a range on a Yes/No is IGNORED rather than refused on read", () => {
    const def = doorComponent({ paramSchema: { "n6.on": { range: { min: 0, max: 1 } } } });
    expect(declaredParameters(def)[3].range).toBeUndefined();
  });

  it("⚠⚠ an INVERTED range is dropped — clamping into it has no answer", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { range: { min: 48, max: 24 } } } });
    expect(declaredParameters(def)[1].range).toBeUndefined();
  });

  it("an open end is kept open", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { range: { min: 24 } } } });
    const p = declaredParameters(def)[1];
    expect(p.range).toEqual({ min: 24 });
    expect(clampToRange(p, 1e9)).toBe(1e9);
    expect(clampToRange(p, 3)).toBe(24);
  });
});

describe("⚠⚠ the DERIVED label — better than the raw key, and why", () => {
  it("names a number by the socket its wire drives, beside its node", () => {
    const labels = declaredParameters(doorComponent()).map(paramLabel);
    // The template is the catalogue's, so the expectation is built from it.
    const shape = (drives: string, node: string) =>
      CATALOG["component.param.unnamed"].replace("{drives}", drives).replace("{node}", node);
    expect(labels.slice(0, 3)).toEqual([shape("x, y", "n0"), shape("x", "n1"), shape("y", "n2")]);
  });

  it("⚠ never the raw key", () => {
    for (const p of declaredParameters(doorComponent())) expect(paramLabel(p)).not.toBe(p.id);
  });

  it("a parameter that is not a number node's value is named by itself", () => {
    const labels = declaredParameters(doorComponent()).map(paramLabel);
    expect(labels[3]).toContain("on");
    expect(labels[4]).toContain("op");
  });

  it("an unwired number falls back to its parameter name", () => {
    const def = doorComponent();
    const lone: BlockDefinition = { ...def, graph: { nodes: def.graph!.nodes, wires: [] } };
    expect(declaredParameters(lone)[1].drives).toBe("value");
  });
});

describe("range refusals, at a prompt", () => {
  const ranged = (range: { min?: number; max?: number }) =>
    declaredParameters(doorComponent({ paramSchema: { "n1.value": { name: "Width", range } } }))[1];

  it("says nothing inside the range, including AT both ends", () => {
    const p = ranged({ min: 24, max: 48 });
    expect([rangeProblem(p, 24), rangeProblem(p, 36), rangeProblem(p, 48)]).toEqual([null, null, null]);
  });

  it("names the parameter and both ends when a closed range is missed", () => {
    const p = ranged({ min: 24, max: 48 });
    expect(rangeProblem(p, 50)).toBe(
      CATALOG["component.validate.between"].replace("{name}", "Width").replace("{min}", "24").replace("{max}", "48"),
    );
    expect(rangeProblem(p, 20)).not.toBeNull();
  });

  it("an open end refuses only the other side", () => {
    expect(rangeProblem(ranged({ min: 24 }), 1e9)).toBeNull();
    expect(rangeProblem(ranged({ min: 24 }), 20)).toContain("24");
    expect(rangeProblem(ranged({ max: 48 }), -1e9)).toBeNull();
    expect(rangeProblem(ranged({ max: 48 }), 50)).toContain("48");
  });
});

describe("the Properties palette's rows for a placed component (.amsys §3.3)", () => {
  it("offers one row per EXPOSED parameter, named, as the right control", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { name: "Width" }, "n6.on": { visible: true } } });
    const rows = componentParamFields(def);
    expect(rows.map((r) => [r.field.label, r.field.kind])).toEqual([
      ["n0.value", "number"],
      ["n1.value", "number"],
      ["n2.value", "number"],
      // ⚠ A SWITCH for the Yes/No — the owner's standing rule, toggles not checkboxes.
      ["n6.on", "toggle"],
    ]);
    expect(rows[1].name).toBe("Width");
  });

  it("⚠ an ordinary block offers none", () => {
    expect(componentParamFields(doorComponent({ graph: undefined }))).toEqual([]);
  });

  it("reads THIS instance's value, and writes to THIS instance only", () => {
    const def = doorComponent();
    const width = componentParamFields(def)[1].field;
    if (width.kind !== "number") throw new Error("width is not a number row");
    const r = ref({ params: { "n1.value": 42 } });
    expect(width.get(r)).toBe(42);
    const next = width.set(r, 40) as BlockRefEntity;
    expect(next.params).toEqual({ "n1.value": 40 });
    // The definition is untouched — the row edits an instance.
    expect(def.params!["n1.value"]).toBe(36);
  });

  it("⚠⚠ setting it back to the default REMOVES the override rather than freezing it", () => {
    const width = componentParamFields(doorComponent())[1].field;
    if (width.kind !== "number") throw new Error("width is not a number row");
    const next = width.set(ref({ params: { "n1.value": 42 } }), 36) as BlockRefEntity;
    expect("params" in next).toBe(false);
  });

  it("⚠ …where 'default' means the CONFIGURATION's value when one is chosen", () => {
    // Removing an override equal to the declared default while a state says 48
    // would show 48 — not the 36 the drafter typed.
    const def = doorComponent({ configurations: [{ name: "Wide", params: { "n1.value": 48 } }] });
    const width = componentParamFields(def)[1].field;
    if (width.kind !== "number") throw new Error("width is not a number row");
    const onWide = ref({ state: "Wide" });
    expect(width.get(onWide)).toBe(48);
    expect((width.set(onWide, 36) as BlockRefEntity).params).toEqual({ "n1.value": 36 });
    expect("params" in (width.set(onWide, 48) as BlockRefEntity)).toBe(false);
  });

  it("⚠⚠ REFUSES a value past the range, and says why in INSERT's words (0.6.4 drive test, D4)", () => {
    /**
     * It CLAMPED: 5000 typed into a 600–1200 Width became 1200 with nothing
     * said, while INSERT refused the same value with a message. A box can be
     * typed into again, so it is refused like a prompt; only a GESTURE (a
     * grip), which cannot be re-asked, stops at the limit.
     */
    const def = doorComponent({ paramSchema: { "n1.value": { name: "Width", range: { min: 24, max: 48 } } } });
    const row = componentParamFields(def)[1];
    const width = row.field;
    if (width.kind !== "number") throw new Error("width is not a number row");
    expect(width.set(ref(), 60), "stored something other than what was typed").toBeNull();
    expect(width.set(ref(), 3)).toBeNull();
    expect(row.refusal?.("60")).toBe("Width must be from 24 to 48.");
    expect(row.refusal?.("3")).toBe("Width must be from 24 to 48.");
    // ⚠ The same sentence INSERT's prompt refuses with — one rule, one wording.
    expect(row.refusal?.("60")).toBe(rangeProblem(declaredParameters(def)[1], 60));
    // Inside the range, including AT both ends, it is taken and nothing is said.
    for (const v of [24, 36, 48]) {
      expect((width.set(ref(), v) as BlockRefEntity).params?.["n1.value"] ?? 36).toBe(v);
      expect(row.refusal?.(String(v))).toBeNull();
    }
  });

  it("⚠ a one-sided range says which side", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { name: "Width", range: { min: 24 } } } });
    const row = componentParamFields(def)[1];
    expect(row.refusal?.("3")).toBe("Width must be at least 24.");
    expect(row.refusal?.("1e9")).toBeNull();
  });

  it("⚠ keeps an override for a HIDDEN parameter when a shown one is edited", () => {
    const width = componentParamFields(doorComponent())[1].field;
    if (width.kind !== "number") throw new Error("width is not a number row");
    const next = width.set(ref({ params: { "n7.op": "subtract" } }), 40) as BlockRefEntity;
    expect(next.params).toEqual({ "n7.op": "subtract", "n1.value": 40 });
  });
});

describe("grips follow the presentation", () => {
  it("⚠⚠ a HIDDEN number gets no handle", () => {
    const shown = componentGrips(doorComponent(), {}).map((g) => g.key);
    expect(shown).toContain("n1.value");
    const hidden = componentGrips(doorComponent({ paramSchema: { "n1.value": { visible: false } } }), {}).map(
      (g) => g.key,
    );
    expect(hidden).not.toContain("n1.value");
    // The control: hiding one does not hide the others.
    expect(hidden).toContain("n2.value");
  });

  it("⚠ a drag past the range stops AT the range", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { range: { min: 24, max: 48 } } } });
    const lookup = (id: string) => (id === "Door" ? def : undefined);
    const r = ref();
    const grips = worldComponentGrips(r, lookup);
    const i = grips.findIndex((g) => g.key === "n1.value");
    expect(i).toBeGreaterThanOrEqual(0);
    const g = grips[i];
    const far = { x: g.at.x + g.dir.x * 1000, y: g.at.y + g.dir.y * 1000 };
    expect(applyComponentGrip(r, lookup, i, far)!.params).toEqual({ "n1.value": 48 });
  });
});
