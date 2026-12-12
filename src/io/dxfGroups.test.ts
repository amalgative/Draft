import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { mergeDxf, mergeDxfResult } from "../commands/file/mergeImport";
import { Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { makeLine, type Entity } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";

/**
 * §7.7's GROUPS from a DXF — review 3.18's READ half, and the ruling on Q11
 * (2026-10-03): an incoming group whose name the drawing already uses is
 * RENAMED to the next free `Name (n)`, the report names both spellings, and
 * nothing already in the drawing changes.
 *
 * The file is written by ezdxf (`tools/ezdxfGroupFixture.py`), not by hand: a
 * fixture typed from the same reading of the format as the reader would agree
 * with it whatever that reading was. ezdxf's OWN reading of what each group
 * holds is the `.json` beside it.
 */
const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-groups.dxf", FIXTURES), "utf8") as string;
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-groups.json", FIXTURES), "utf8") as string) as {
  groups: { name: string; members: { handle: string; type: string; x: number; y: number }[] }[];
};

/** Where a member sits, which is how a test finds it: Draft mints its own ids. */
const at = (e: Entity): string => {
  const p = e.type === "line" ? e.a : e.type === "circle" ? e.center : null;
  return p ? `${e.type}@${p.x},${p.y}` : e.type;
};
const key = (m: { type: string; x: number; y: number }) => `${m.type.toLowerCase()}@${m.x},${m.y}`;

function setup(existing: Entity[] = []) {
  const drawing = new Drawing("d", "D");
  for (const e of existing) drawing.add(e);
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `m${n++}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  return { drawing, said, ctx };
}

const renames = (said: { text: string; severity?: string }[]) => said.filter((s) => /renamed/.test(s.text));
const groupOf = (d: Drawing): Map<string, string | undefined> =>
  new Map(d.everyEntity().map((e) => [at(e), e.group]));

describe("§7.7 — a DXF's GROUP objects are read into Entity.group", () => {
  it("matches ezdxf's own reading, member by member, the unnamed group under a generated name", () => {
    const r = importDxf(TEXT, (() => { let n = 0; return () => `e${n++}`; })());
    const draft = new Map(r.entities.map((e) => [at(e), e.group]));
    // The FIRST group the file lists wins for an object in two (§7.7: one group).
    const first = new Map<string, string>();
    for (const g of ORACLE.groups) for (const m of g.members) if (!first.has(key(m))) first.set(key(m), g.name);
    expect(first.size).toBe(4);
    for (const [where, name] of first) {
      expect(draft.get(where), where).toBe(name === "*A1" ? "Group1" : name);
    }
    expect(draft.get("line@50,0")).toBeUndefined();
    // The door line ezdxf also lists under Stairs — one object, counted once.
    expect(ORACLE.groups.find((g) => g.name === "Stairs")!.members.map(key)).toContain("line@0,0");
    expect(r.groupMembershipsDropped).toBe(1);
    // Read, so not reported as refused — and nothing else in the file was either.
    expect([...r.unsupported]).toEqual([]);
    expect(r.skipped).toBe(0);
  });

  it("reads NOTHING from a file with no OBJECTS section — an R12 file has no groups", () => {
    const r12 = ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "1", "21", "0",
      "0", "ENDSEC", "0", "EOF"].join("\n");
    const r = importDxf(r12, () => "x");
    expect(r.entities[0].group).toBeUndefined();
    expect(r.groupMembershipsDropped).toBe(0);
  });
});

describe("§7.7 / Q11 — OPEN: a fresh drawing has no names to clash with", () => {
  it("keeps every name as the file spells it and says nothing about renaming", () => {
    const { drawing, said, ctx } = setup();
    expect(mergeDxf(ctx, TEXT, "DXF")).toBe(true);
    expect(drawing.groupsInUse()).toEqual(["Doors", "Group1", "Stairs"]);
    expect(drawing.groupMembers("Doors")).toHaveLength(2);
    expect(drawing.groupMembers("Stairs")).toHaveLength(1);
    expect(renames(said)).toEqual([]);
    // The object in two groups IS said: a membership did not arrive.
    expect(said.filter((s) => /more than one group/.test(s.text)).map((s) => s.text)).toEqual([
      "1 object was in more than one group — Draft keeps an object in one group only, so it stays in the first group the file lists and has left the others.",
    ]);
  });
});

describe("§7.7 / Q11 — a MERGE renames the incoming group, and nothing that exists changes", () => {
  const mine = () => ({ ...makeLine("mine", { x: 100, y: 100 }, { x: 110, y: 100 }, "0"), group: "Doors" });

  it("renames Doors to Doors (2), names both, and leaves the drawing's own Doors alone", () => {
    const { drawing, said, ctx } = setup([mine()]);
    expect(mergeDxf(ctx, TEXT, "DXF")).toBe(true);
    expect(drawing.groupMembers("Doors").map((e) => e.id)).toEqual(["mine"]);
    expect(drawing.get("mine")!.group).toBe("Doors");
    expect(drawing.groupMembers("Doors (2)").map(at).sort()).toEqual(["line@0,0", "line@0,5"]);
    // No clash, no rename.
    expect(drawing.groupMembers("Stairs")).toHaveLength(1);
    expect(renames(said).map((s) => s.text)).toEqual([
      "1 group was renamed because this drawing already has a group of that name — \"Doors\" → \"Doors (2)\". The drawing's own groups are unchanged.",
    ]);
    expect(renames(said)[0].severity).toBeUndefined();
  });

  it("a SECOND clash takes the next free number — Doors (3)", () => {
    const { drawing, said, ctx } = setup([mine()]);
    mergeDxf(ctx, TEXT, "DXF");
    mergeDxf(ctx, TEXT, "DXF");
    expect(drawing.groupMembers("Doors")).toHaveLength(1);
    expect(drawing.groupMembers("Doors (2)")).toHaveLength(2);
    expect(drawing.groupMembers("Doors (3)")).toHaveLength(2);
    // Stairs is the drawing's after the first merge, so the second one clashes too.
    expect(drawing.groupMembers("Stairs (2)")).toHaveLength(1);
    // The UNNAMED group is given the next free generated name, and that is not
    // reported: the file never called it Group1, so there is nothing renamed.
    expect(drawing.groupMembers("Group1")).toHaveLength(1);
    expect(drawing.groupMembers("Group2")).toHaveLength(1);
    expect(drawing.groupMembers("Group1 (2)")).toHaveLength(0);
    const second = renames(said)[1].text;
    expect(second).toBe(
      "2 groups were renamed because this drawing already has groups of those names — \"Doors\" → \"Doors (3)\", \"Stairs\" → \"Stairs (2)\". The drawing's own groups are unchanged.",
    );
  });

  it("compares names case-insensitively, as §7.7 does — `doors` in the drawing is a clash", () => {
    const { drawing, ctx } = setup([{ ...mine(), group: "doors" }]);
    mergeDxf(ctx, TEXT, "DXF");
    expect(drawing.get("mine")!.group).toBe("doors");
    expect(drawing.groupMembers("Doors (2)")).toHaveLength(2);
    expect(drawing.groupMembers("doors")).toHaveLength(1);
  });

  it("skips a number the FILE already uses, so two incoming groups never merge", () => {
    const { drawing, ctx } = setup([mine()]);
    const r = importDxf(TEXT, (() => { let n = 0; return () => `e${n++}`; })());
    for (const e of r.entities) if (e.group === "Stairs") e.group = "Doors (2)";
    mergeDxfResult(ctx, r, "DXF");
    expect(drawing.groupMembers("Doors (2)").map(at)).toEqual(["line@30,0"]);
    expect(drawing.groupMembers("Doors (3)").map(at).sort()).toEqual(["line@0,0", "line@0,5"]);
  });

  it("renames on a SHEET too — a group's name is the drawing's, not a space's", () => {
    const { drawing, ctx } = setup([mine()]);
    const r = importDxf(TEXT, (() => { let n = 0; return () => `e${n++}`; })());
    const doors = r.entities.filter((e) => e.group === "Doors");
    r.entities = r.entities.filter((e) => e.group !== "Doors");
    r.layouts = [{ name: "Sheet", paper: { width: 279.4, height: 215.9 }, entities: doors }];
    mergeDxfResult(ctx, r, "DXF");
    expect(drawing.get("mine")!.group).toBe("Doors");
    expect(groupOf(drawing).get("line@0,5")).toBe("Doors (2)");
    expect(groupOf(drawing).get("line@0,0")).toBe("Doors (2)");
  });
});
