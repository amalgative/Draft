import { describe, expect, it } from "vitest";
import type { BlockDefinition, ParamSchema } from "./block";
import { doorComponent } from "./__fixtures__/doorComponent";
import { componentContents, effectiveParams, isDerived, type RefParams } from "./component";
import {
  cycleText,
  formulaProblem,
  formulaText,
  readersOf,
  resolveFormula,
  unconsumedParameters,
  withFormula,
} from "./componentFormula";
import { parameterChanges, redeclareParameters, undeclareParameter } from "./componentRedeclare";
import type { Entity } from "./entity";

/**
 * `.amsys` §3.1's `formula`, in the engine — resolving what an author types,
 * refusing by name, and evaluating in dependency order wherever a value is read.
 *
 * The fixture is the door with two formula INPUTS added: `Opening` (n8) and
 * `Frame` (n9), unwired number nodes, so `Width = Opening + 2*Frame` is the
 * §3.1 example. ⚠ 40 + 2·3 = 46, which is NOT the door's default width (36): a
 * formula that silently fell back to its default would read as a different
 * number, never as the right one.
 */
const framed = (schema: Record<string, ParamSchema> = {}, over: Partial<BlockDefinition> = {}): BlockDefinition => {
  const base = doorComponent();
  return {
    ...base,
    graph: {
      nodes: [
        ...base.graph!.nodes,
        { id: "n8", type: "number", params: { value: 40 } },
        { id: "n9", type: "number", params: { value: 3 } },
      ],
      wires: base.graph!.wires,
    },
    params: { ...base.params, "n8.value": 40, "n9.value": 3 },
    paramSchema: {
      "n1.value": { name: "Width", kind: "length" },
      "n2.value": { name: "Height", kind: "length" },
      "n8.value": { name: "Opening", kind: "length" },
      "n9.value": { name: "Frame", kind: "length" },
      ...schema,
    },
    ...over,
  };
};

/** The definition with `id` set by what an author typed — or the test fails saying why not. */
function set(def: BlockDefinition, id: string, typed: string): BlockDefinition {
  const r = resolveFormula(def, id, typed);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.problem)}`);
  return withFormula(def, id, r.stored);
}

/** How wide an instance DRAWS — the rectangle's far corner. */
function drawnWidth(def: BlockDefinition, ref: RefParams = {}): number {
  const xs = componentContents(def, ref).flatMap((e: Entity) =>
    e.type === "polyline" ? e.vertices.map((v) => v.x) : [],
  );
  return Math.max(...xs);
}

describe("an author's formula is STORED by id and SHOWN by name", () => {
  it("rewrites each name to its parameter's id, keeping what was typed around it", () => {
    const r = resolveFormula(framed(), "n1.value", "Opening + 2*Frame");
    expect(r).toEqual({ ok: true, stored: "n8.value + 2*n9.value" });
  });

  it("finds a name ignoring case, takes an id as written, and drops a leading `=`", () => {
    expect(resolveFormula(framed(), "n1.value", "=opening + 2 * FRAME")).toEqual({
      ok: true,
      stored: "n8.value + 2 * n9.value",
    });
    expect(resolveFormula(framed(), "n1.value", "n8.value*2")).toEqual({ ok: true, stored: "n8.value*2" });
  });

  it("⚠ a name with a space is typed in brackets, and shown in brackets", () => {
    const def = framed({ "n8.value": { name: "Clear opening", kind: "length" } });
    const r = resolveFormula(def, "n1.value", "[clear opening] + 2*Frame");
    expect(r).toEqual({ ok: true, stored: "n8.value + 2*n9.value" });
    expect(formulaText(def, "n8.value + 2*n9.value")).toBe("[Clear opening] + 2*Frame");
  });

  it("⚠⚠ a RENAME breaks nothing — §3.1: the id is what everything references", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    const renamed: BlockDefinition = {
      ...def,
      paramSchema: { ...def.paramSchema, "n8.value": { name: "Rough", kind: "length" } },
    };
    expect(effectiveParams(renamed, {})["n1.value"]).toBe(46);
    expect(formulaText(renamed, formulaOfWidth(renamed))).toBe("Rough + 2*Frame");
  });

  it("⚠ an unnamed parameter is shown by its id, which is what can be typed back", () => {
    const def = set(framed(), "n1.value", "n0.value + Opening");
    expect(formulaText(def, formulaOfWidth(def))).toBe("n0.value + Opening");
  });
});

const formulaOfWidth = (def: BlockDefinition): string => def.paramSchema!["n1.value"].formula!;

describe("⚠⚠ what a formula cannot be is REFUSED, by name", () => {
  it("a name that is not a parameter — named", () => {
    expect(resolveFormula(framed(), "n1.value", "Opening + Trim")).toEqual({
      ok: false,
      problem: { kind: "unknown", name: "Trim" },
    });
  });

  it("a parameter that is not a number — named", () => {
    expect(resolveFormula(framed({ "n6.on": { name: "Swing" } }), "n1.value", "Opening + Swing")).toEqual({
      ok: false,
      problem: { kind: "notNumber", name: "Swing" },
    });
  });

  it("text that is not arithmetic", () => {
    for (const s of ["Opening +", "Opening Frame", "", "Opening'"]) {
      expect(resolveFormula(framed(), "n1.value", s), s).toEqual({ ok: false, problem: { kind: "syntax" } });
    }
  });

  it("⚠ a foot or inch mark outside a LENGTH's formula — an angle's `'` would be minutes", () => {
    expect(resolveFormula(framed(), "n1.value", "Opening + 1'")).toEqual({ ok: true, stored: "n8.value + 1'" });
    const angled = framed({ "n0.value": { name: "Swing", kind: "angle" } });
    expect(resolveFormula(angled, "n0.value", "45 + 1'")).toEqual({ ok: false, problem: { kind: "marks" } });
    const plain = framed({ "n0.value": { name: "Count" } });
    expect(resolveFormula(plain, "n0.value", '2"')).toEqual({ ok: false, problem: { kind: "marks" } });
  });

  it("⚠⚠ a cycle, NAMED in the order the formulas read — `Width → Opening → Width`", () => {
    const def = set(framed(), "n8.value", "Width - 2*Frame");
    const r = resolveFormula(def, "n1.value", "Opening + 2*Frame");
    expect(r).toEqual({ ok: false, problem: { kind: "cycle", path: ["n1.value", "n8.value", "n1.value"] } });
    if (r.ok || r.problem.kind !== "cycle") throw new Error("unreachable");
    expect(cycleText(def, r.problem.path)).toBe("Width → Opening → Width");
  });

  it("⚠ a cycle through THREE, and one through itself", () => {
    let def = set(framed(), "n8.value", "Frame * 10");
    def = set(def, "n9.value", "Height / 20");
    const r = resolveFormula(def, "n2.value", "Opening * 2");
    expect(r.ok).toBe(false);
    if (r.ok || r.problem.kind !== "cycle") throw new Error("not a cycle");
    expect(cycleText(def, r.problem.path)).toBe("Height → Opening → Frame → Height");
    const self = resolveFormula(framed(), "n1.value", "Width + 1");
    expect(self).toEqual({ ok: false, problem: { kind: "cycle", path: ["n1.value", "n1.value"] } });
  });

  it("⚠ REPLACING a formula is not a cycle with the one it replaces", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    expect(resolveFormula(def, "n1.value", "Opening + 3*Frame").ok).toBe(true);
  });
});

describe("⚠⚠ a derived value is computed WHEREVER a value is read — in dependency order", () => {
  const def = set(framed(), "n1.value", "Opening + 2*Frame");

  it("at the defaults, and from an instance's own inputs", () => {
    expect(effectiveParams(def, {})["n1.value"]).toBe(46);
    expect(effectiveParams(def, { params: { "n8.value": 50 } })["n1.value"]).toBe(56);
    expect(drawnWidth(def, { params: { "n8.value": 50 } })).toBe(56);
  });

  it("⚠⚠ an instance's OWN value for it is not used, nor a configuration's", () => {
    expect(effectiveParams(def, { params: { "n1.value": 99 } })["n1.value"]).toBe(46);
    const stated: BlockDefinition = { ...def, configurations: [{ name: "Big", params: { "n1.value": 99, "n9.value": 5 } }] };
    expect(effectiveParams(stated, { state: "Big" })["n1.value"]).toBe(50);
  });

  it("⚠ a formula reading ANOTHER formula's parameter sees it settled, whatever the declared order", () => {
    // n0 is declared FIRST and reads Width, which is declared after it.
    const chained = set(def, "n0.value", "Width / 2");
    expect(effectiveParams(chained, {})["n0.value"]).toBe(23);
    expect(effectiveParams(chained, { params: { "n9.value": 5 } })["n0.value"]).toBe(25);
  });

  it("⚠ an integer's answer is ROUNDED, and any answer held inside its range", () => {
    const counted = set(framed({ "n2.value": { name: "Count", kind: "integer" } }), "n2.value", "Opening / 3");
    expect(effectiveParams(counted, {})["n2.value"]).toBe(13);
    const ranged = set(framed({ "n1.value": { name: "Width", kind: "length", range: { max: 44 } } }), "n1.value", "Opening + 2*Frame");
    expect(effectiveParams(ranged, {})["n1.value"]).toBe(44);
  });

  it("⚠⚠ UNITS: a length's formula is in drawing units, and a foot mark is twelve of them", () => {
    const feet = set(framed(), "n1.value", "Opening + 1'");
    expect(effectiveParams(feet, {})["n1.value"]).toBe(52);
  });

  it("⚠ an ANGLE's formula is in degrees — the same number the parameter stores", () => {
    const swung = set(framed({ "n0.value": { name: "Swing", kind: "angle" } }), "n0.value", "Frame * 30");
    expect(effectiveParams(swung, {})["n0.value"]).toBe(90);
  });
});

describe("⚠⚠ a stored formula that does not work holds its DEFAULT — never a guess", () => {
  const raw = (id: string, formula: string, schema: Record<string, ParamSchema> = {}): BlockDefinition => {
    const def = framed(schema);
    return { ...def, paramSchema: { ...def.paramSchema, [id]: { ...def.paramSchema![id], formula } } };
  };

  it("a name that is not declared — and `formulaProblem` names it", () => {
    const def = raw("n1.value", "n77.value + 1");
    expect(effectiveParams(def, {})["n1.value"]).toBe(36);
    expect(formulaProblem(def, "n1.value")).toEqual({ kind: "unknown", name: "n77.value" });
  });

  it("a division by zero, and text that does not parse", () => {
    expect(effectiveParams(raw("n1.value", "n8.value / (n9.value - 3)"), {})["n1.value"]).toBe(36);
    const bad = raw("n1.value", "n8.value +");
    expect(effectiveParams(bad, {})["n1.value"]).toBe(36);
    expect(formulaProblem(bad, "n1.value")).toEqual({ kind: "syntax" });
  });

  it("⚠⚠ a CYCLE written by hand: EVERY parameter on it falls back, not whichever the walk reached first", () => {
    let def = raw("n1.value", "n8.value + 1");
    def = { ...def, paramSchema: { ...def.paramSchema, "n8.value": { name: "Opening", formula: "n1.value - 1" } } };
    const v = effectiveParams(def, {});
    expect([v["n1.value"], v["n8.value"]]).toEqual([36, 40]);
    expect(formulaProblem(def, "n8.value")).toEqual({ kind: "cycle", path: ["n8.value", "n1.value", "n8.value"] });
  });

  it("⚠ a formula on a Yes/No is IGNORED — arithmetic has no Yes/No answer", () => {
    const def = raw("n6.on", "1");
    expect(isDerived(def, "n6.on")).toBe(false);
    expect(effectiveParams(def, {})["n6.on"]).toBe(true);
  });

  it("⚠ a working formula has no problem", () => {
    expect(formulaProblem(set(framed(), "n1.value", "Opening + 2*Frame"), "n1.value")).toBeNull();
  });
});

describe("`withFormula` — setting and clearing one", () => {
  it("⚠⚠ the DEFAULT becomes the answer, in `params` AND in the graph, and the stored geometry follows", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    expect(def.params!["n1.value"]).toBe(46);
    expect(def.graph!.nodes.find((n) => n.id === "n1")!.params.value).toBe(46);
    expect(drawnWidth({ ...def, graph: undefined })).toBe(46);
  });

  it("⚠ drops the parameter from every configuration, keeping the configuration", () => {
    const def = set(
      framed({}, { configurations: [{ name: "Big", params: { "n1.value": 60, "n2.value": 90 } }] }),
      "n1.value",
      "Opening + 2*Frame",
    );
    expect(def.configurations).toEqual([{ name: "Big", params: { "n2.value": 90 } }]);
  });

  it("⚠⚠ CLEARING keeps the value it had — nothing moves — and the parameter is typeable again", () => {
    const def = set(framed({}, {}), "n1.value", "Opening + 2*Frame");
    const moved: BlockDefinition = { ...def, params: { ...def.params, "n9.value": 5 } };
    const cleared = withFormula(moved, "n1.value", undefined);
    expect(isDerived(cleared, "n1.value")).toBe(false);
    expect(cleared.params!["n1.value"]).toBe(50);
    expect(cleared.paramSchema!["n1.value"]).toEqual({ name: "Width", kind: "length" });
  });

  it("⚠ an entry that held ONLY a formula is removed whole when it is cleared", () => {
    const def = set(framed({ "n0.value": {} }), "n0.value", "Frame + 1");
    expect(def.paramSchema!["n0.value"]).toEqual({ formula: "n9.value + 1" });
    expect("n0.value" in withFormula(def, "n0.value", undefined).paramSchema!).toBe(false);
  });
});

describe("who READS a parameter — `.amsys` §3.2's consumer warning, and Remove's refusal", () => {
  it("names the formulas that read a parameter", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    expect(readersOf(def, "n8.value").map((p) => p.id)).toEqual(["n1.value"]);
    expect(readersOf(def, "n2.value")).toEqual([]);
  });

  it("⚠ a formula naming ITSELF (hand-written) is not a reader of its own parameter", () => {
    // Removing Width then must not be refused as "read by Width".
    const def = framed({ "n1.value": { name: "Width", formula: "n1.value + 1" } });
    expect(readersOf(def, "n1.value")).toEqual([]);
  });

  it("⚠⚠ an unwired number no formula names has NO consumer; naming it in a formula gives it one", () => {
    expect(unconsumedParameters(framed()).map((p) => p.id)).toEqual(["n8.value", "n9.value"]);
    const half = set(framed(), "n1.value", "Opening + 2");
    expect(unconsumedParameters(half).map((p) => p.id)).toEqual(["n9.value"]);
    expect(unconsumedParameters(set(framed(), "n1.value", "Opening + 2*Frame"))).toEqual([]);
  });

  it("⚠ a wired number, and a parameter of any other node, always has one", () => {
    const ids = unconsumedParameters(framed()).map((p) => p.id);
    for (const id of ["n0.value", "n1.value", "n2.value", "n6.on", "n7.op"]) expect(ids).not.toContain(id);
  });
});

describe("⚠⚠ a formula through BCLOSE's re-declaration and COMPPARAM Remove", () => {
  it("survives when everything it names survives", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    const after = redeclareParameters(def, def.graph!);
    expect(after.paramSchema!["n1.value"].formula).toBe("n8.value + 2*n9.value");
    expect(parameterChanges(def, after).formulasCleared).toEqual([]);
  });

  it("⚠⚠ LOSES the formula — and only the formula — when a parameter it names is gone, and says so", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    const graph = { ...def.graph!, nodes: def.graph!.nodes.filter((n) => n.id !== "n9") };
    const after = redeclareParameters(def, graph);
    expect(after.paramSchema!["n1.value"]).toEqual({ name: "Width", kind: "length" });
    expect(parameterChanges(def, after).formulasCleared.map((p) => p.id)).toEqual(["n1.value"]);
    // Typeable again, at the value the graph holds — the formula's last answer.
    expect(effectiveParams(after, {})["n1.value"]).toBe(46);
  });

  it("⚠ a DERIVED parameter's stored default outside its range is not reported — it is only the fallback", () => {
    // Stored default 46 (the answer when set), range now at most 44: its VALUE
    // is held at 44 by the range, so "outside its range" would be false news.
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    const ranged: BlockDefinition = {
      ...def,
      paramSchema: { ...def.paramSchema, "n1.value": { ...def.paramSchema!["n1.value"], range: { max: 44 } } },
    };
    const after = redeclareParameters(ranged, ranged.graph!);
    expect(parameterChanges(ranged, after).defaultOutsideRange).toEqual([]);
    // …while a TYPEABLE one in the same state is.
    const typed: BlockDefinition = {
      ...ranged,
      paramSchema: { ...ranged.paramSchema, "n1.value": { name: "Width", kind: "length", range: { max: 44 } } },
    };
    expect(parameterChanges(typed, redeclareParameters(typed, typed.graph!)).defaultOutsideRange.map((p) => p.id)).toEqual(["n1.value"]);
  });

  it("⚠ removing a DERIVED parameter writes its formula's answer into the graph, so nothing moves", () => {
    const def = set(framed(), "n1.value", "Opening + 2*Frame");
    const moved: BlockDefinition = { ...def, params: { ...def.params, "n9.value": 5 } };
    const after = undeclareParameter(moved, "n1.value");
    expect(after.graph!.nodes.find((n) => n.id === "n1")!.params.value).toBe(50);
  });
});
