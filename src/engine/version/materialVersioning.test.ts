import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { History, type Command } from "../commands/history";
import {
  AddMaterialCommand,
  DeleteMaterialCommand,
  UpdateMaterialCommand,
} from "../commands/materialCommands";
import { RestoreCommand, currentTableRow } from "../commands/restoreCommand";
import { newMaterial } from "../scene/materialEdit";
import type { Material } from "../scene/material";
import { VersionLog, tableKey, type Delta, type TableRecord } from "./versionLog";
import { mergeTableChains } from "./merge";
import { applyIncoming } from "../../net/applyIncoming";

/**
 * MATERIALS in §18's log — a `material` table kind keyed by ID (decided
 * 2026-10-03; `docs/internal/REVIEW_SWEEP_2026-10-02.md` M.6, Q3 option (a)).
 *
 * ⚠⚠ **The identity is the material's ID, never its name, and every test here
 * that matters is one where the two disagree.** Names repeat — one real model
 * holds five `White`s — so the fixture starts with TWO materials called
 * `White`. A test whose materials all had different names could not tell an
 * id-keyed log from a name-keyed one, which is the mutation this file was
 * checked against (see the report in the commit that added it).
 *
 * Driven through the REAL commands the Materials panel runs, recorded by the
 * real `History.onExecuted` seam, restored by the real `RestoreCommand` — the
 * same three `restoreNameTables.test.ts` uses for layers.
 */

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };

/** Two `White`s and a `Steel`, by id — the shape a real 3DM import has. */
const base = (): Material[] => [
  newMaterial("m-a", "White"),
  newMaterial("m-b", "White"),
  newMaterial("m-c", "Steel"),
];

function rig(materials: Material[] = base()) {
  const drawing = new Drawing("d", "D");
  for (const m of materials) drawing.setMaterial(m);
  const history = new History();
  const versions = new VersionLog();
  history.onExecuted((d, label) => {
    versions.append({
      label,
      time: 0,
      author: "",
      before: d.before,
      after: d.after,
      ...(d.tables ? { tables: d.tables } : {}),
    });
  });
  /** `VRESTORE`'s own three calls: `restoreTo`, `currentTableRow`, `RestoreCommand`. */
  const restore = (at: number) => {
    const r = versions.restoreTo(at, (id) => drawing.get(id), (k, n) => currentTableRow(drawing, k, n));
    history.execute(
      new RestoreCommand(
        drawing,
        { before: r.before, after: r.after },
        { before: r.tables?.before ?? [], after: r.tables?.after ?? [] },
        "Restore",
        r.spaces,
      ),
    );
  };
  const tables = (i = versions.length - 1) => versions.deltas()[i]!.tables!;
  return { drawing, history, versions, restore, tables };
}

const recolour = (d: Drawing, id: string, c = RED) => new UpdateMaterialCommand(d, id, { diffuse: { ...c } });
const rename = (d: Drawing, id: string, name: string) =>
  new UpdateMaterialCommand(d, id, { name }, "Rename material");

describe("every material command records a row keyed by ID", () => {
  it("ADD — absent before, the whole material after, its id as the key", () => {
    const { drawing, history, tables } = rig();
    history.execute(new AddMaterialCommand(drawing, newMaterial("m-new", "Brick")));
    const { before, after } = tables();
    expect(before).toEqual([]);
    expect(after).toHaveLength(1);
    expect(after[0]!.kind).toBe("material");
    // ⚠⚠ The KEY is the id; the name is a VALUE, like the colour beside it.
    expect(after[0]!.name).toBe("m-new");
    expect(after[0]!.value.name).toBe("Brick");
    expect(after[0]!.value.diffuse).toBeDefined();
    expect(after[0]!.value, "the id is the key, not a field").not.toHaveProperty("id");
  });

  it("EDIT — the whole material both sides, differing only where it was edited", () => {
    const { drawing, history, tables } = rig();
    history.execute(recolour(drawing, "m-b"));
    const { before, after } = tables();
    expect(before.map((r) => r.name)).toEqual(["m-b"]);
    expect(after.map((r) => r.name)).toEqual(["m-b"]);
    expect(after[0]!.value.diffuse).toEqual(RED);
    expect({ ...before[0]!.value, diffuse: RED }).toEqual(after[0]!.value);
  });

  it("⚠⚠ RENAME — a VALUE edit: the key does not move", () => {
    const { drawing, history, tables } = rig();
    history.execute(rename(drawing, "m-a", "Brick"));
    const { before, after } = tables();
    expect(tableKey(before[0]!)).toBe(tableKey(after[0]!));
    expect(before[0]!.value.name).toBe("White");
    expect(after[0]!.value.name).toBe("Brick");
  });

  it("DELETE — the whole material before, nothing after", () => {
    const { drawing, history, tables } = rig();
    history.execute(new DeleteMaterialCommand(drawing, "m-c"));
    const { before, after } = tables();
    expect(before.map((r) => [r.name, r.value.name])).toEqual([["m-c", "Steel"]]);
    expect(after).toEqual([]);
  });

  it("an edit that changes nothing, or a material that is gone, records NOTHING", () => {
    const { drawing, history, versions } = rig();
    const shine = drawing.material("m-a")!.shine;
    history.execute(new UpdateMaterialCommand(drawing, "m-a", { shine }));
    history.execute(new UpdateMaterialCommand(drawing, "no-such", { shine: 3 }));
    history.execute(new DeleteMaterialCommand(drawing, "no-such"));
    expect(versions.length).toBe(0);
  });
});

/**
 * §18.3's merge, over material rows — two drafters from one base.
 *
 * ⚠ Each side is its OWN drawing and its own log, both starting from `base()`;
 * the deltas each recorded are what `mergeTableChains` is handed, exactly as a
 * branch merge or a room hands it two chains.
 */
function sides(mine: (d: Drawing) => Command[], theirs: (d: Drawing) => Command[]) {
  const a = rig();
  const b = rig();
  for (const c of mine(a.drawing)) a.history.execute(c);
  for (const c of theirs(b.drawing)) b.history.execute(c);
  return mergeTableChains(a.versions.deltas(), b.versions.deltas());
}

describe("merging two drafters' material edits", () => {
  it("⚠⚠ the SAME material, the same property, differently — a CONFLICT", () => {
    const m = sides(
      (d) => [recolour(d, "m-a", RED)],
      (d) => [recolour(d, "m-a", BLUE)],
    );
    expect(m.merged).toEqual([]);
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]).toMatchObject({ kind: "material", name: "m-a", properties: ["diffuse"] });
  });

  it("DIFFERENT materials — clean, both kept", () => {
    const m = sides(
      (d) => [recolour(d, "m-a", RED)],
      (d) => [recolour(d, "m-c", BLUE)],
    );
    expect(m.conflicts).toEqual([]);
    expect(m.merged.map((r) => r.name).sort()).toEqual(["m-a", "m-c"]);
  });

  it("⚠⚠ two materials with the SAME NAME are two rows, and never merge into one", () => {
    // The case a name key gets wrong in both directions at once: it would call
    // these one `White` edited twice — a CONFLICT about a material neither
    // drafter shares — and resolving it would write one White over the other.
    const m = sides(
      (d) => [recolour(d, "m-a", RED)],
      (d) => [recolour(d, "m-b", BLUE)],
    );
    expect(m.conflicts).toEqual([]);
    const byId = new Map(m.merged.map((r) => [r.name, r]));
    expect([...byId.keys()].sort()).toEqual(["m-a", "m-b"]);
    expect(byId.get("m-a")!.value.diffuse).toEqual(RED);
    expect(byId.get("m-b")!.value.diffuse).toEqual(BLUE);
    expect(byId.get("m-a")!.value.name).toBe("White");
    expect(byId.get("m-b")!.value.name).toBe("White");
  });

  it("⚠ one RENAMES while the other RECOLOURS the same material — clean, both land", () => {
    // A rename is a value edit for a material, so it is disjoint from a colour.
    // For a LAYER the same pair is a key change against an edit, and conflicts.
    const m = sides(
      (d) => [rename(d, "m-a", "Brick")],
      (d) => [recolour(d, "m-a", BLUE)],
    );
    expect(m.conflicts).toEqual([]);
    expect(m.merged).toHaveLength(1);
    expect(m.merged[0]!.name).toBe("m-a");
    expect(m.merged[0]!.value).toMatchObject({ name: "Brick", diffuse: BLUE });
  });

  it("both RENAME it, differently — a conflict on `name`", () => {
    const m = sides(
      (d) => [rename(d, "m-a", "Brick")],
      (d) => [rename(d, "m-a", "Plaster")],
    );
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]!.properties).toEqual(["name"]);
  });

  it("one DELETES what the other edited — a conflict, never silently either", () => {
    const m = sides(
      (d) => [new DeleteMaterialCommand(d, "m-c")],
      (d) => [recolour(d, "m-c", BLUE)],
    );
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]!.mine).toBeUndefined();
    expect(m.conflicts[0]!.theirs?.value.diffuse).toEqual(BLUE);
  });
});

describe("VRESTORE puts a material back", () => {
  it("a RECOLOUR comes back, as one undoable step that APPENDS", () => {
    const { drawing, history, versions, restore } = rig();
    const was = structuredClone(drawing.material("m-b")!);
    const mark = versions.mark("v1");
    history.execute(recolour(drawing, "m-b"));
    const steps = versions.length;

    restore(mark.at);
    expect(drawing.material("m-b")).toEqual(was);
    expect(versions.length, "restoring APPENDS").toBe(steps + 1);
    // ⚠ The OTHER White is untouched — matched by id, not by the shared name.
    expect(drawing.material("m-a")).toEqual(base()[0]);
    expect(drawing.materials().map((m) => m.id), "and the table's ORDER is kept").toEqual([
      "m-a",
      "m-b",
      "m-c",
    ]);

    history.undo();
    expect(drawing.material("m-b")!.diffuse).toEqual(RED);
  });

  it("a RENAME comes back under the same id", () => {
    const { drawing, history, versions, restore } = rig();
    const mark = versions.mark("v1");
    history.execute(rename(drawing, "m-a", "Brick"));
    restore(mark.at);
    expect(drawing.material("m-a")!.name).toBe("White");
    expect(drawing.materials()).toHaveLength(3);
  });

  it("a DELETED material comes back whole; an ADDED one goes", () => {
    const { drawing, history, versions, restore } = rig();
    const steel = structuredClone(drawing.material("m-c")!);
    const mark = versions.mark("v1");
    history.execute(new DeleteMaterialCommand(drawing, "m-c"));
    history.execute(new AddMaterialCommand(drawing, newMaterial("m-new", "Brick")));
    restore(mark.at);
    expect(drawing.material("m-c")).toEqual(steel);
    expect(drawing.material("m-new")).toBeUndefined();

    // And undoing the restore puts back exactly what it replaced, order included.
    history.undo();
    expect(drawing.materials().map((m) => m.id)).toEqual(["m-a", "m-b", "m-new"]);
  });

  it("⚠ two ids differing only in CASE are two materials — the id is exact", () => {
    // `acad:${name}` keeps the drawing's spelling, and two imports can land
    // `acad:Brick` and `acad:brick` side by side; the table is a `Map`, so they
    // are two materials and a case-folding key would make them one row.
    const { drawing, history, versions, restore } = rig([
      newMaterial("acad:Brick", "Brick"),
      newMaterial("acad:brick", "brick"),
    ]);
    const mark = versions.mark("v1");
    history.execute(recolour(drawing, "acad:Brick", RED));
    history.execute(recolour(drawing, "acad:brick", BLUE));
    expect(versions.tableDiff(mark.at).size).toBe(2);
    restore(mark.at);
    expect(drawing.material("acad:Brick")!.diffuse).toEqual(base()[0]!.diffuse);
    expect(drawing.material("acad:brick")!.diffuse).toEqual(base()[0]!.diffuse);
  });
});

describe("a peer's material work reaches this drawing (§18.5)", () => {
  const peer = (build: (d: Drawing) => Command[]): Delta[] => {
    const p = rig();
    for (const c of build(p.drawing)) p.history.execute(c);
    return [...p.versions.deltas()];
  };

  it("their recolour lands on the material with that ID, not on its namesake", () => {
    const { drawing, history, versions } = rig();
    const theirs = peer((d) => [recolour(d, "m-b", BLUE)]);
    const res = applyIncoming(drawing, history, versions, { branch: "main", room: "r", theirs, merge: null });
    expect(res.applied).toBe(true);
    expect(drawing.material("m-b")!.diffuse).toEqual(BLUE);
    expect(drawing.material("m-a")!.diffuse).not.toEqual(BLUE);
  });

  it("⚠⚠ their DELETE lands — it was folded away and never applied", () => {
    const { drawing, history, versions } = rig();
    const theirs = peer((d) => [new DeleteMaterialCommand(d, "m-c")]);
    applyIncoming(drawing, history, versions, { branch: "main", room: "r", theirs, merge: null });
    expect(drawing.material("m-c")).toBeUndefined();
    expect(drawing.materials()).toHaveLength(2);
  });
});

describe("the row survives the log's own round trip", () => {
  it("serialize → JSON → hydrate keeps the id key and the name value", () => {
    const { drawing, history, versions } = rig();
    const mark = versions.mark("v1");
    history.execute(rename(drawing, "m-b", "Chalk"));
    const reopened = new VersionLog();
    reopened.hydrate(JSON.parse(JSON.stringify(versions.serialize())));
    const [c] = [...reopened.tableDiff(mark.at).values()];
    expect(c).toMatchObject({ kind: "material", name: "m-b", change: "changed", properties: ["name"] });
    expect((c!.after as TableRecord).value.name).toBe("Chalk");
  });
});
