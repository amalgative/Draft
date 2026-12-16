import { describe, expect, it } from "vitest";
import {
  CLIPBOARD_TAG,
  decodeClipboard,
  encodeClipboard,
  mergeByName,
  mergeTables,
  respellReferences,
} from "./clipboard";
import { newMaterial } from "./materialEdit";
import type { WblockContent } from "./wblock";

/**
 * §6.15's payload and collision rule, tested where the decisions are.
 *
 * `navigator.clipboard` is the one part of this feature neither vitest nor the
 * preview exercises the way the packaged app does, so everything that DECIDES
 * anything is here, behind a string in and a string out.
 */
const empty = (over: Partial<WblockContent> = {}): WblockContent => ({
  entities: [],
  blocks: [],
  layers: [],
  textStyles: [],
  dimStyles: [],
  plotStyleTables: [],
  ...over,
});

const layer = (id: string, color: string) =>
  ({ id, name: id, color, lineweight: 0.25, linetype: "Continuous", on: true, frozen: false }) as never;

describe("the clipboard payload", () => {
  it("round-trips", () => {
    const content = empty({ entities: [{ id: "1", type: "line" } as never] });
    const back = decodeClipboard(encodeClipboard(content));
    expect(back?.tag).toBe(CLIPBOARD_TAG);
    expect(back?.content.entities).toHaveLength(1);
  });

  it("⚠ refuses foreign text rather than guessing at it", () => {
    // The system clipboard mostly holds somebody's email.
    expect(decodeClipboard("Dear Sir, please find attached")).toBeNull();
    expect(decodeClipboard("")).toBeNull();
    expect(decodeClipboard("{}")).toBeNull();
    expect(decodeClipboard('{"tag":"something-else","version":1,"content":{}}')).toBeNull();
  });

  it("refuses a payload from a NEWER build", () => {
    // Two versions installed during a beta is the ordinary state, and a reader
    // that assumed today's shape would build entities out of a format it has
    // never seen.
    const ahead = JSON.stringify({ tag: CLIPBOARD_TAG, version: 99, content: empty() });
    expect(decodeClipboard(ahead)).toBeNull();
  });

  it("tolerates a payload missing the optional tables", () => {
    const thin = JSON.stringify({ tag: CLIPBOARD_TAG, version: 1, content: { entities: [] } });
    expect(decodeClipboard(thin)?.content.blocks).toEqual([]);
  });
});

describe("§6.15's collision rule — the target wins, and is told", () => {
  const byId = (t: { id: string }) => t.id;

  it("keeps the target's definition and reports the adoption", () => {
    const target = [layer("WALLS", "red")];
    const incoming = [layer("WALLS", "blue")];
    const m = mergeByName(target, incoming, byId);
    expect(m.merged).toHaveLength(1);
    expect((m.merged[0] as unknown as { color: string }).color, "the target's colour survives").toBe("red");
    expect(m.adopted).toEqual(["WALLS"]);
  });

  it("creates a name the target does not have, with the properties it arrived with", () => {
    const m = mergeByName([layer("WALLS", "red")], [layer("DOORS", "green")], byId);
    expect(m.merged).toHaveLength(2);
    expect(m.adopted).toEqual([]);
    expect((m.merged[1] as unknown as { color: string }).color).toBe("green");
  });

  it("⚠⚠ collides case-INSENSITIVELY, and respells the reference", () => {
    // Every table lookup in the app is case-insensitive and RENAME refuses a
    // collision on that basis, so `walls` and `WALLS` are one layer. Creating
    // both would put two rows in the table that every consumer reads as one.
    const m = mergeByName([layer("WALLS", "red")], [layer("walls", "blue")], byId);
    expect(m.merged, "one layer, not two").toHaveLength(1);
    expect(m.adopted).toEqual(["WALLS"]);
    expect(m.respell.get("walls"), "the entity must be repointed at the target's spelling").toBe("WALLS");
  });

  it("does not respell when the spellings already agree", () => {
    const m = mergeByName([layer("WALLS", "red")], [layer("WALLS", "blue")], byId);
    expect(m.respell.size).toBe(0);
  });

  it("⚠⚠ says NOTHING when the colliding definitions are identical", () => {
    // The rule a driven test forced: every drawing has layer `0` and a
    // `Standard` style by construction, so a report keyed on the NAME fires on
    // every paste ever made — including between two drawings from one template,
    // where the whole point is that nothing changes. Substituting a definition
    // for an identical one substitutes nothing.
    const m = mergeByName([layer("WALLS", "red")], [layer("WALLS", "red")], byId);
    expect(m.merged, "still de-duplicated").toHaveLength(1);
    expect(m.adopted, "and silent").toEqual([]);
  });

  it("⚠ reports only what genuinely DIFFERS, never everything carried", () => {
    const target = [layer("A", "red"), layer("B", "red")];
    const m = mergeByName(target, [layer("A", "green"), layer("C", "green")], byId);
    expect(m.adopted, "A differs and is reported; C is new; B was not carried").toEqual(["A"]);
  });
});

describe("mergeTables", () => {
  const target = {
    layers: [layer("WALLS", "red")],
    textStyles: [{ id: "Standard", name: "Standard" } as never],
    dimStyles: [{ id: "Standard", name: "Standard" } as never],
    plotStyleTables: [{ name: "Monochrome", styles: [] } as never],
    blocks: [{ id: "DOOR", name: "DOOR" } as never],
  };

  it("⚠⚠ keys the plot style table by NAME — it is the one table with no id", () => {
    // Assuming `id` compiled for four of the five tables and would have silently
    // skipped this one, creating a duplicate Monochrome on every paste.
    const m = mergeTables(
      target,
      empty({ plotStyleTables: [{ name: "Monochrome", styles: [{ name: "x" }] } as never] }),
    );
    expect(m.plotStyleTables.merged, "one Monochrome, not two").toHaveLength(1);
    expect(m.adopted, "and it DIFFERS, so it is reported").toContain("Monochrome");
  });

  it("collects every adopted name into one de-duplicated report", () => {
    const m = mergeTables(
      target,
      empty({
        layers: [layer("WALLS", "blue")],
        textStyles: [{ id: "Standard", name: "Standard", font: "other" } as never],
        dimStyles: [{ id: "Standard", name: "Standard", scale: 2 } as never],
      }),
    );
    // "Standard" is both a text style and a dimension style; reported ONCE, or a
    // drafter reads one collision as two problems.
    expect(m.adopted).toEqual(["Standard", "WALLS"]);
  });

  it("reports nothing when nothing collides", () => {
    expect(mergeTables(target, empty({ layers: [layer("NEW", "green")] })).adopted).toEqual([]);
  });

  it("⚠ and reports nothing for a paste between two drawings from one template", () => {
    // The commonest paste there is: every name matches, every definition is the
    // same, and the drafter should see one line about objects and nothing else.
    expect(mergeTables(target, empty({
      layers: [layer("WALLS", "red")],
      textStyles: [{ id: "Standard", name: "Standard" } as never],
      plotStyleTables: [{ name: "Monochrome", styles: [] } as never],
    })).adopted).toEqual([]);
  });

  it("carries materials through encode/decode, merges new materials, and respells refs", () => {
    const mExisting = newMaterial("Mat-Steel", "Steel");
    const mUpdated = { ...mExisting, id: "mat-steel", shine: 99 };
    const mNew = newMaterial("mat-copper", "Copper");
    const payload = decodeClipboard(
      encodeClipboard(
        empty({
          entities: [{ id: "1", type: "line", layerId: "0", material: "mat-steel" } as never],
          materials: [mUpdated, mNew],
        }),
      ),
    );
    expect(payload?.content.materials?.map((m) => m.id)).toEqual(["mat-steel", "mat-copper"]);

    const merged = mergeTables(
      {
        layers: [],
        textStyles: [],
        dimStyles: [],
        plotStyleTables: [],
        blocks: [],
        materials: [mExisting],
      },
      payload!.content,
    );
    expect(merged.materials.merged.map((m) => m.id)).toEqual(["Mat-Steel", "mat-copper"]);
    expect(merged.adopted).toContain("Mat-Steel");
    const respelled = respellReferences(payload!.content.entities[0], merged);
    expect(respelled.material).toBe("Mat-Steel");
  });
});
