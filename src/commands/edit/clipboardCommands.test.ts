import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type LineEntity } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { decodeClipboard } from "../../engine/scene/clipboard";

/**
 * §6.15's COPYCLIP and PASTECLIP, DRIVEN.
 *
 * ⚠ `navigator.clipboard` is stubbed, as `tabCommands.test.ts` stubs it for
 * COPYPATH. That is the honest limit of this file and it is stated rather than
 * implied: it proves the commands' DECISIONS, not that the platform hands over
 * the clipboard in a packaged build — the `hasTauri()` seam neither harness can
 * see. What it does cover is everything that could be wrong for a reason.
 */
let held = "";
const stubClipboard = (over: Partial<{ writeText: unknown; readText: unknown }> = {}) =>
  vi.stubGlobal("navigator", {
    clipboard: {
      writeText: (t: string) => {
        held = t;
        return Promise.resolve();
      },
      readText: () => Promise.resolve(held),
      ...over,
    },
  });

afterEach(() => vi.unstubAllGlobals());

async function run(d: Drawing, id: string, answers: string[]): Promise<string[]> {
  const log: string[] = [];
  const s = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void s.run(registry.get(id)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    s.submitText(a);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  s.cancel();
  return log;
}

const lines = (d: Drawing): LineEntity[] =>
  [...d.modelSpace().all()].filter((e): e is LineEntity => e.type === "line");

function drawing(): Drawing {
  const d = new Drawing("d", "D");
  d.add(makeLine("l1", { x: 10, y: 10 }, { x: 20, y: 10 }, "0"));
  return d;
}

describe("COPYCLIP", () => {
  it("puts the selection on the clipboard as Draft content", async () => {
    stubClipboard();
    const d = drawing();
    d.setSelection(["l1"]);
    const log = await run(d, "edit.copyclip", []);
    expect(log.join(" ")).toContain("1 object copied");
    expect(decodeClipboard(held)?.content.entities).toHaveLength(1);
  });

  it("⚠ says so when the platform refuses the write", async () => {
    // A copy that silently did nothing is discovered at the paste, in another
    // drawing, with the source no longer selected.
    stubClipboard({ writeText: () => Promise.reject(new Error("not focused")) });
    const d = drawing();
    d.setSelection(["l1"]);
    const log = await run(d, "edit.copyclip", []);
    expect(log.join(" ")).toMatch(/clipboard/i);
  });
});

describe("PASTECLIP", () => {
  it("pastes into ANOTHER drawing at the point given", async () => {
    stubClipboard();
    const from = drawing();
    from.setSelection(["l1"]);
    await run(from, "edit.copyclip", []);

    const into = new Drawing("e", "E");
    const log = await run(into, "edit.pasteclip", ["100,100"]);
    expect(lines(into)).toHaveLength(1);
    expect(log.join(" ")).toContain("1 object pasted");
    // Anchored by the bounds corner (10,10), so the line starts where asked.
    expect(lines(into)[0].a.x).toBeCloseTo(100, 6);
    expect(lines(into)[0].a.y).toBeCloseTo(100, 6);
  });

  it("⚠⚠ re-mints ids, so copy-and-paste WITHIN one drawing does not collide", async () => {
    // The commonest paste of all, and the one that would put two objects under
    // one handle if the ids travelled.
    stubClipboard();
    const d = drawing();
    d.setSelection(["l1"]);
    await run(d, "edit.copyclip", []);
    await run(d, "edit.pasteclip", ["50,50"]);
    const ids = lines(d).map((e) => e.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size, "two objects, two ids").toBe(2);
  });

  it("adopts a colliding layer and REPORTS it", async () => {
    stubClipboard();
    const from = new Drawing("d", "D");
    from.addLayer({ id: "WALLS", name: "WALLS", color: "#ff0000", lineweight: 0.25,
      linetype: "Continuous", on: true, frozen: false } as never);
    from.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 0 }, "WALLS"));
    from.setSelection(["l1"]);
    await run(from, "edit.copyclip", []);

    const into = new Drawing("e", "E");
    into.addLayer({ id: "WALLS", name: "WALLS", color: "#0000ff", lineweight: 0.25,
      linetype: "Continuous", on: true, frozen: false } as never);
    const log = await run(into, "edit.pasteclip", ["0,0"]);
    const said = log.join(" ");
    expect(said).toContain("1 object pasted");
    // ⚠ The message is the point. Other CAD programs adopt silently; §13.2's rule
    // is that a substitution is reported, and a drafter whose walls changed
    // colour has nothing else on screen to explain it.
    expect(said).toContain("WALLS");
    expect(into.layer("WALLS")?.color, "the target's colour survives").toBe("#0000ff");
  });

  it("says nothing about collisions when nothing collided", async () => {
    stubClipboard();
    const from = drawing();
    from.setSelection(["l1"]);
    await run(from, "edit.copyclip", []);
    const log = await run(new Drawing("e", "E"), "edit.pasteclip", ["0,0"]);
    expect(log.join(" "), "a report for a paste that changed nothing is noise").not.toMatch(
      /already existed/,
    );
  });

  it("refuses text that is not Draft content, by name", async () => {
    held = "Dear Sir, please find attached";
    stubClipboard();
    const d = new Drawing("e", "E");
    const log = await run(d, "edit.pasteclip", []);
    expect(lines(d)).toHaveLength(0);
    expect(log.join(" ")).toMatch(/COPYCLIP/);
  });

  it("carries the closure, not just the selection", async () => {
    // §7.8: a pasted object without what it cannot draw without is a fragment.
    stubClipboard();
    const from = drawing();
    from.setSelection(["l1"]);
    await run(from, "edit.copyclip", []);
    const content = decodeClipboard(held)!.content;
    expect(content.layers.length, "the layer it resolves through travels with it").toBeGreaterThan(0);
  });

  it("is ONE undoable step", async () => {
    stubClipboard();
    const d = drawing();
    d.setSelection(["l1"]);
    await run(d, "edit.copyclip", []);
    await run(d, "edit.pasteclip", ["50,50"]);
    expect(lines(d)).toHaveLength(2);
    const { historyFor } = await import("../../engine/commands/historyFor");
    historyFor(d).undo();
    expect(lines(d), "one undo must take the whole paste").toHaveLength(1);
  });
});
