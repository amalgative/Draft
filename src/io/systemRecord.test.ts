import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import {
  READS_UP_TO,
  SCHEMA_VERSION,
  SYSTEM_SCHEMA_VERSION,
  describeDropped,
  deserialize,
  serialize,
} from "./amdr";
import { loadXref } from "./xrefLoad";
import { newSystemDefinition, type SystemDefinition } from "../engine/system/systemDefinition";

/**
 * ⛔⛔ **The `.amsys` RECORD in the file** — *Draft — System Definition Spec* §2.
 *
 * ⚠⚠ **Every round trip here is compared against the INPUT, never against a
 * second trip of itself.** A field the WRITER drops vanishes from both sides of
 * a round trip compared to itself, and the passthrough rows are exactly where a
 * writer or a reader would quietly strip what it does not model.
 */

/** A system with something in every field, and fields this build does not know. */
function fullRecord(): SystemDefinition {
  return {
    id: "0b7e5d3c-1111-4222-8333-444455556666",
    meta: { name: "Frame", category: "any opaque words", version: 7, author: "Ada", description: "Two leaves" },
    parameters: [
      {
        id: "a-1",
        name: "Width",
        kind: "area", // a kind Draft does not honour — kept, not refused
        scope: "type",
        default: 900,
        range: { min: 1, max: 2000 },
        formula: "a-2 * 2",
        role: "some-role-draft-never-reads",
        visible: false,
        unknownToDraft: { nested: [1, 2] },
      },
      { id: "a-2", name: "Half", kind: "length", scope: "instance", default: true },
    ],
    framework: {
      reference_planes: [{ id: "a-3", strong: true, at: { x: 0 } }],
      reference_lines: [{ through: ["a-3"] }],
      dimensions: [{ between: ["a-3", "a-3"], label: "a-1" }],
    },
    nested: [{ id: "ffff0000-0000-4000-8000-000000000002", version: 4, note: "kept" }],
    host: { anything: ["at", "all"], depth: 3 },
    representations: [{ id: "a-4", view_kind: "a_slot_draft_has_never_heard_of", members: ["e1"] }],
  } as SystemDefinition;
}

function systemDrawing(def: SystemDefinition = fullRecord()): Drawing {
  const d = new Drawing("d1", "Frame");
  d.add(makeLine("e1", pt(0, 0), pt(10, 0), "0"));
  d.setSystem(def);
  return d;
}

/** Serialize, as the file holds it — through JSON, as both writers do. */
const asFile = (d: Drawing): Record<string, unknown> =>
  JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;

describe("⛔⛔ a drawing's file is untouched by system definitions existing", () => {
  it("⛔ a drawing writes NO record and the version it always wrote", () => {
    const file = asFile(new Drawing("d1", "Plain"));
    expect(file).not.toHaveProperty("system");
    expect(file.version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION, "a drawing's version moved — every 0.6.5 would refuse every new drawing").toBe(3);
  });

  it("⚠ and opens with no record, reporting nothing", () => {
    const out = deserialize(asFile(new Drawing("d1", "Plain")), "d2");
    expect(out.drawing.system).toBeNull();
    expect(out.dropped.system.record).toBe(false);
  });
});

describe("⛔⛔ a SYSTEM writes version 4, so a build that predates it REFUSES the file", () => {
  it("⛔⛔ the system's file carries SYSTEM_SCHEMA_VERSION, above what 0.6.5 reads", () => {
    // 0.6.5 refuses `version > 3`. Measured on its routing: had it opened the
    // file, it would own the path and save the record away.
    expect(asFile(systemDrawing()).version).toBe(SYSTEM_SCHEMA_VERSION);
    expect(SYSTEM_SCHEMA_VERSION).toBeGreaterThan(SCHEMA_VERSION);
  });

  it("⚠ this build reads both, and refuses anything newer than either", () => {
    expect(READS_UP_TO).toBe(SYSTEM_SCHEMA_VERSION);
    const file = asFile(systemDrawing());
    expect(() => deserialize(file, "d2")).not.toThrow();
    file.version = READS_UP_TO + 1;
    expect(() => deserialize(file, "d2")).toThrow(/newer/);
  });
});

describe("⛔⛔ the record comes back as it was WRITTEN — against the input, field by field", () => {
  it("⛔⛔ every field, including every one this build does not model (§1's opacity)", () => {
    const input = fullRecord();
    const out = deserialize(asFile(systemDrawing(input)), "d2");
    expect(out.drawing.system).toEqual(input);
    expect(describeDropped(out.dropped)).toBeNull();
  });

  it("⛔ category, role, view_kind and host are stored VERBATIM — Draft never interprets them", () => {
    const back = deserialize(asFile(systemDrawing()), "d2").drawing.system!;
    expect(back.meta.category).toBe("any opaque words");
    expect(back.parameters[0]!.role).toBe("some-role-draft-never-reads");
    expect(back.representations[0]!.view_kind).toBe("a_slot_draft_has_never_heard_of");
    expect(back.host).toEqual({ anything: ["at", "all"], depth: 3 });
    expect(back.parameters[0]!.kind, "an unhonoured kind was refused rather than kept").toBe("area");
  });

  it("⚠ the record is a COPY in the file — editing the DTO cannot reach the live drawing", () => {
    const d = systemDrawing();
    const dto = serialize(d) as unknown as { system: { meta: { name: string } } };
    dto.system.meta.name = "changed";
    expect(d.system!.meta.name).toBe("Frame");
  });

  it("⚠ the geometry is the drawing's own entities — not a second list", () => {
    const out = deserialize(asFile(systemDrawing()), "d2");
    expect([...out.drawing.all()].map((e) => e.id)).toEqual(["e1"]);
    expect(out.drawing.system).not.toHaveProperty("geometry");
  });

  it("⚠ reading a system does not leave the drawing looking edited", () => {
    expect(deserialize(asFile(systemDrawing()), "d2").drawing.modified).toBe(false);
  });
});

describe("⛔⛔ what §3.3 and §6 write into the record comes back — `value`, `drives`, `named_configurations`", () => {
  /**
   * ⚠ These ride §2's PASSTHROUGH: no reader or writer change was made for
   * them, which is the point of the passthrough, and the cross-read fixture
   * already carries unknown row and top-level fields through BOTH writers
   * (`fixtures/amdr-cross/input.json`'s `future`). This pins the three Draft
   * now READS, against the input, so a reader that started stripping would
   * lose a system's flex state and its tests on the next save.
   */
  it("⛔⛔ a flexed, bound system with configurations reopens exactly as written", () => {
    const input = {
      ...fullRecord(),
      parameters: [
        { ...fullRecord().parameters[0]!, drives: "n1.value", value: 1200 },
        fullRecord().parameters[1]!,
      ],
      named_configurations: [{ name: "Wide", values: { "a-1": 1800 } }],
    } as SystemDefinition;
    const out = deserialize(asFile(systemDrawing(input)), "d2");
    expect(out.drawing.system).toEqual(input);
    expect(describeDropped(out.dropped)).toBeNull();
  });
});

describe("⛔ §13.1 — a damaged record costs the damage, and SAYS so", () => {
  const read = (edit: (system: Record<string, any>) => void) => {
    const file = asFile(systemDrawing());
    edit(file.system as Record<string, any>);
    return deserialize(file, "d2");
  };

  it("⛔⛔ a record whose ID will not parse is LOST — the file opens as a drawing, and is told so", () => {
    const out = read((s) => delete s.id);
    expect(out.drawing.system).toBeNull();
    expect(out.dropped.system.record).toBe(true);
    expect(describeDropped(out.dropped)).toContain("system definition record");
    // The geometry is not the record's to lose.
    expect([...out.drawing.all()]).toHaveLength(1);
  });

  it("⚠ a bad meta field resets THAT field, and is counted", () => {
    const out = read((s) => (s.meta.category = 42));
    expect(out.drawing.system!.meta.category).toBe("");
    expect(out.drawing.system!.meta.name).toBe("Frame");
    expect(out.dropped.system.meta).toBe(1);
  });

  it("⚠ a meta that is not a record loses all five fields — counted as five", () => {
    const out = read((s) => (s.meta = "nonsense"));
    expect(out.drawing.system!.meta).toEqual({ name: "", category: "", version: 1, author: "", description: "" });
    expect(out.dropped.system.meta).toBe(5);
  });

  it("⚠ a host that is not a record is reported, and a null one is not", () => {
    expect(read((s) => (s.host = "x")).dropped.system.host).toBe(true);
    expect(read((s) => (s.host = null)).dropped.system.host).toBe(false);
  });

  it("⚠ a list that is not a list is lost WHOLE and named by its §2.2 field", () => {
    const out = read((s) => (s.framework.reference_planes = "no"));
    expect(out.drawing.system!.framework.reference_planes).toEqual([]);
    expect(out.dropped.system.tables).toEqual(["reference_planes"]);
    expect(describeDropped(out.dropped)).toContain("reference_planes");
  });

  it("⛔ §2.3 — a parameter repeating an id is DROPPED, the first kept, and counted", () => {
    const out = read((s) => s.parameters.push({ ...s.parameters[0], name: "Impostor" }));
    const params = out.drawing.system!.parameters;
    expect(params.map((p) => p.id)).toEqual(["a-1", "a-2"]);
    expect(params[0]!.name).toBe("Width");
    expect(out.dropped.system.rows.parameters).toBe(1);
  });

  it("⚠ the same rule for reference planes and representations, which §2.3 also names", () => {
    const out = read((s) => {
      s.framework.reference_planes.push({ id: "a-3" });
      s.representations.push({ id: "a-4", view_kind: "other" });
    });
    expect(out.dropped.system.rows.reference_planes).toBe(1);
    expect(out.dropped.system.rows.representations).toBe(1);
    expect(out.drawing.system!.representations[0]!.view_kind).toBe("a_slot_draft_has_never_heard_of");
  });

  it("⚠ a parameter with no id is one row lost, not the record", () => {
    const out = read((s) => delete s.parameters[1].id);
    expect(out.drawing.system!.parameters.map((p) => p.id)).toEqual(["a-1"]);
    expect(out.dropped.system.rows.parameters).toBe(1);
  });
});

describe("⛔⛔ §10 — a system is never placed by a LIVE link", () => {
  it("⛔⛔ XREF refuses a system definition, by its CONTENT, whatever it is called", async () => {
    const json = JSON.stringify(serialize(systemDrawing()));
    for (const path of ["/lib/frame.amsys", "/lib/renamed.amdr"]) {
      const load = await loadXref({ path, mode: "attach", hostPath: "/host.amdr", read: async () => json });
      expect(load.definition.source?.status, path).toBe("unresolved");
      expect(load.definition.source?.problem).toContain("system definition");
      expect(load.definition.entities).toEqual([]);
    }
  });

  it("⚠ the control — the same file WITHOUT the record references fine", async () => {
    const d = systemDrawing();
    d.setSystem(null);
    const json = JSON.stringify(serialize(d));
    const load = await loadXref({ path: "/lib/plain.amdr", mode: "attach", hostPath: "/host.amdr", read: async () => json });
    expect(load.definition.source?.status).toBe("loaded");
    expect(load.definition.entities).toHaveLength(1);
  });
});

describe("⚠ a new system is version 1, empty, with no host", () => {
  it("⚠ newSystemDefinition", () => {
    const def = newSystemDefinition({ id: "x", name: "N", category: "C" });
    expect(def).toEqual({
      id: "x",
      meta: { name: "N", category: "C", version: 1, author: "", description: "" },
      parameters: [],
      framework: { reference_planes: [], reference_lines: [], dimensions: [] },
      nested: [],
      host: null,
      representations: [],
    });
  });
});
