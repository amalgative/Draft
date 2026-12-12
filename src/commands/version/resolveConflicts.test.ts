import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { GhostBuffer } from "../ghost";
import { mergeChains, mergeTableChains, type Merge, type TableMerge } from "../../engine/version/merge";
import { resolveConflicts } from "./resolveConflicts";
import { makeLine } from "../../engine/scene/entity";
import { newLayer } from "../../engine/scene/layer";
import { tableRowOf, type Delta } from "../../engine/version/versionLog";
import { pt } from "../../engine/geometry/vec";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import type { CommandContext } from "../types";

/**
 * §18.4's DRAWN conflict surface, driven.
 *
 * ⚠ **Through a real `CommandSession`**, so the prompts, the keywords and the ghost
 * are the ones a drafter meets. A test that called `resolve()` directly would prove
 * the engine works — which two other files already do — and nothing about whether a
 * drafter can reach it.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

const line = (id: string, y: number) => makeLine(id, pt(0, y), pt(10, y), "0");
const move = (id: string, from: number, to: number): Delta => ({
  label: "Move", time: 0, author: "", before: [line(id, from)], after: [line(id, to)],
});

function rig() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  const prompts: string[] = [];
  return { drawing, session, echoes, prompts };
}

/**
 * Run `resolveConflicts` inside a real command, answering with the given inputs.
 *
 * ⚠ A command, not a bare call — `getPoint` and `getString` only resolve inside a
 * running one, which is the same reason `session.test.ts` has a harness at all.
 */
async function drive(
  session: CommandSession,
  merge: { entities: Merge; tables: TableMerge },
  answers: readonly (string | { cancel: true })[],
) {
  let out: { entities: Merge; tables: TableMerge } | null | undefined;
  let ctxSeen: CommandContext | null = null;
  const running = session.run({
    id: "test.resolve",
    title: "Resolve",
    aliases: ["testresolve"],
    async run(ctx) {
      ctxSeen = ctx;
      out = await resolveConflicts(ctx, merge);
    },
  });
  for (const a of answers) {
    await settle();
    if (typeof a === "string") session.submitText(a);
    else session.cancel();
  }
  await settle();
  await running;
  return { out, ctx: ctxSeen };
}

/** Two sides moving one wall — §18.3's same-property conflict. */
function wallConflict() {
  return mergeChains([move("w1", 0, 5)], [move("w1", 0, 9)]);
}

/**
 * A conflict between two entities the PREVIEW declines to draw.
 *
 * ⚠ An xline has no bounded path — `previewPaths` returns nothing for it on
 * purpose — so `distanceTo` is infinite for BOTH sides whatever the drafter
 * clicks. That is the only way to reach the tie below, and it is why the case
 * survived so long: it needs a conflict between two construction lines.
 */
const xlineAt = (id: string, y: number) =>
  ({ id, type: "xline", at: pt(0, y), dir: pt(1, 0), layerId: "0", ...DEFAULT_APPEARANCE }) as never;
const moveXline = (id: string, from: number, to: number): Delta => ({
  label: "Move", time: 0, author: "", before: [xlineAt(id, from)], after: [xlineAt(id, to)],
});
function unpointableConflict() {
  return mergeChains([moveXline("x1", 0, 5)], [moveXline("x1", 0, 9)]);
}

/**
 * ## ⛔⛔ A POINT THAT CANNOT TELL THE TWO APART IS NOT AN ANSWER
 *
 * `chooseMine` was `distanceTo(mine) <= distanceTo(theirs)`, so when BOTH are
 * infinite the tie went to MINE — **silently, and nobody had decided it.** The
 * note in the source said exactly that and said it was raised with the PM.
 *
 * ⚠ Decided 2026-09-17: ask again. The click carries no information about which
 * version the drafter wants, so resolving to either side is a guess wearing the
 * costume of a choice — and a wrong merge is silent and permanent.
 */
describe("⛔ pointing at a conflict nothing can be pointed at", () => {
  it("⛔⛔ does NOT silently take Mine — it asks again, and the keyword settles it", async () => {
    const { session, echoes } = rig();
    // A point first: it cannot distinguish two xlines. Then a keyword.
    const { out } = await drive(
      session,
      { entities: unpointableConflict(), tables: emptyTables() },
      ["0,5.2", "Theirs"],
    );
    expect(out, "the command gave up instead of re-asking").not.toBeNull();
    expect(out!.entities.conflicts, "left unsettled").toEqual([]);
    // ⛔ THEIRS is y=9. Under the old `<=` this came back as MINE at y=5 — and the
    // drafter's second answer would never have been asked for.
    expect((out!.entities.merged[0] as never as { at: { y: number } }).at.y).toBe(9);
    expect(
      echoes.some((e) => /neither version is near/i.test(e)),
      "re-asked without saying why",
    ).toBe(true);
  });

  /**
   * ⚠ The other half of the ruling: a point that CAN tell them apart still works,
   * and still resolves on the first answer. Without this, a gate that simply
   * refused every point would pass the test above.
   */
  it("⚠ a point that CAN distinguish them still settles it in one answer", async () => {
    const { session } = rig();
    const { out } = await drive(session, { entities: wallConflict(), tables: emptyTables() }, [
      "0,5.2",
    ]);
    expect(out!.entities.conflicts).toEqual([]);
    expect((out!.entities.merged[0] as never as { a: { y: number } }).a.y).toBe(5);
  });
});

describe("⚠⚠ resolving by POINTING", () => {
  it("a pick nearer MY version keeps mine", async () => {
    // §18.4's medium: the drafter clicks the wall they want. Mine sits at y=5 and
    // theirs at y=9, so a click at y=5.2 is unambiguous.
    const { session } = rig();
    const { out } = await drive(session, { entities: wallConflict(), tables: emptyTables() }, [
      "0,5.2",
    ]);
    expect(out!.entities.conflicts, "settled").toEqual([]);
    expect(out!.entities.merged).toHaveLength(1);
    expect((out!.entities.merged[0] as never as { a: { y: number } }).a.y).toBe(5);
  });

  it("and a pick nearer THEIRS takes theirs", async () => {
    // ⚠ The other direction, and the reason it is a separate test: a surface that
    // always returned `mine` would pass the one above and be entirely broken.
    const { session } = rig();
    const { out } = await drive(session, { entities: wallConflict(), tables: emptyTables() }, [
      "0,8.8",
    ]);
    expect((out!.entities.merged[0] as never as { a: { y: number } }).a.y).toBe(9);
  });

  it("keywords answer it too, for a wall two millimetres apart", async () => {
    const { session } = rig();
    const mine = await drive(session, { entities: wallConflict(), tables: emptyTables() }, ["Mine"]);
    expect((mine.out!.entities.merged[0] as never as { a: { y: number } }).a.y).toBe(5);

    const { session: s2 } = rig();
    const theirs = await drive(s2, { entities: wallConflict(), tables: emptyTables() }, ["Theirs"]);
    expect((theirs.out!.entities.merged[0] as never as { a: { y: number } }).a.y).toBe(9);
  });
});

describe("⚠⚠ what is DRAWN", () => {
  it("THEIRS is ghosted; mine is the drawing", async () => {
    // §18.4: *"each drawn twice — mine, and theirs as a ghost"*. Mine is already on
    // screen because a conflicted merge has NOT been applied, so ghosting both would
    // put two previews over an unchanged drawing and make the real geometry the odd
    // one out.
    const { session, drawing } = rig();
    drawing.add(line("w1", 5));
    const merge = { entities: wallConflict(), tables: emptyTables() };

    let ghosted: number[] = [];
    const running = session.run({
      id: "t", title: "t", aliases: ["testresolve"],
      async run(ctx) {
        // Reach the same preview the command line drives, and read what it drew.
        const orig = ctx.getPoint.bind(ctx);
        (ctx as { getPoint: CommandContext["getPoint"] }).getPoint = (req) => {
          const g = new GhostBuffer();
          req.onPreview?.(pt(0, 0), g);
          ghosted = g.paths(0.01).lines.flatMap((l) => l.map((p) => p.y));
          return orig(req);
        };
        await resolveConflicts(ctx, merge);
      },
    });
    await settle();
    session.submitText("Mine");
    await settle();
    await running;

    expect(ghosted.length, "something was ghosted").toBeGreaterThan(0);
    // ⚠ y=9 is THEIRS. y=5 is mine and must NOT be ghosted — it is in the drawing.
    expect(new Set(ghosted)).toEqual(new Set([9]));
  });

  it("⚠ the conflicting entity is SELECTED while it is asked about", async () => {
    // Not decoration: on a busy drawing a ghost alone does not say WHICH wall is
    // being asked about, and the question is meaningless until it does.
    const { session, drawing } = rig();
    drawing.add(line("w1", 5));
    let selectedDuring: string[] = [];
    const running = session.run({
      id: "t", title: "t", aliases: ["testresolve"],
      async run(ctx) {
        const p = resolveConflicts(ctx, { entities: wallConflict(), tables: emptyTables() });
        selectedDuring = [...ctx.drawing.selected];
        await p;
      },
    });
    await settle();
    selectedDuring = [...drawing.selected];
    session.submitText("Mine");
    await settle();
    await running;
    expect(selectedDuring).toEqual(["w1"]);
    expect([...drawing.selected], "and cleared afterwards").toEqual([]);
  });
});

describe("⚠⚠ abandoning", () => {
  it("returns null, so the caller applies NOTHING", async () => {
    // §18.4: *"the drawing is not left half-merged if it is abandoned"* — an
    // unresolved merge is cancelled the way a command is. Escape at ANY conflict
    // discards the ones already settled too, which is why this returns a merge
    // rather than applying as it goes.
    const { session } = rig();
    const two = mergeChains(
      [move("w1", 0, 5), move("w2", 0, 5)],
      [move("w1", 0, 9), move("w2", 0, 9)],
    );
    expect(two.conflicts).toHaveLength(2);
    const { out } = await drive(session, { entities: two, tables: emptyTables() }, [
      "Mine",
      { cancel: true },
    ]);
    expect(out, "one settled, then abandoned — all of it discarded").toBeNull();
  });

  it("and clears the selection it made", async () => {
    const { session, drawing } = rig();
    drawing.add(line("w1", 5));
    await drive(session, { entities: wallConflict(), tables: emptyTables() }, [{ cancel: true }]);
    expect([...drawing.selected]).toEqual([]);
  });
});

describe("a NAME-TABLE conflict", () => {
  it("⚠ is asked in words, because a layer has no geometry to point at", async () => {
    // §18.4's medium is geometry and a layer has none of its own. Pointing at an
    // entity that HAPPENS to be on the layer would be a guess dressed as a pick.
    const mineRow = tableRowOf("layer", { ...newLayer("WALLS"), color: "#ff0000" });
    const theirRow = tableRowOf("layer", { ...newLayer("WALLS"), color: "#0000ff" });
    const base = tableRowOf("layer", { ...newLayer("WALLS"), color: "#000000" });
    const step = (after: typeof mineRow): Delta => ({
      label: "Layer", time: 0, author: "", before: [], after: [],
      tables: { before: [base], after: [after] },
    });
    const tables = mergeTableChains([step(mineRow)], [step(theirRow)]);
    expect(tables.conflicts, "the two colours really do conflict").toHaveLength(1);

    const { session } = rig();
    const { out } = await drive(session, { entities: emptyMerge(), tables }, ["Theirs"]);
    expect(out!.tables.conflicts).toEqual([]);
    expect(out!.tables.merged.map((r) => r.value.color)).toEqual(["#0000ff"]);
  });

  it("and abandoning one discards the whole merge too", async () => {
    const mineRow = tableRowOf("layer", { ...newLayer("WALLS"), color: "#ff0000" });
    const theirRow = tableRowOf("layer", { ...newLayer("WALLS"), color: "#0000ff" });
    const base = tableRowOf("layer", { ...newLayer("WALLS"), color: "#000000" });
    const step = (after: typeof mineRow): Delta => ({
      label: "Layer", time: 0, author: "", before: [], after: [],
      tables: { before: [base], after: [after] },
    });
    const tables = mergeTableChains([step(mineRow)], [step(theirRow)]);
    const { session } = rig();
    const { out } = await drive(session, { entities: emptyMerge(), tables }, [{ cancel: true }]);
    expect(out).toBeNull();
  });
});

describe("the vacuous case", () => {
  it("a merge with no conflicts is returned untouched, and asks nothing", async () => {
    // The guard that keeps a clean merge from prompting: `VMERGE` and the transport
    // both call this only when there are conflicts today, but a surface that asked a
    // question about nothing would be a dialog on every successful sync.
    const { session, echoes } = rig();
    const clean = mergeChains([move("a", 0, 5)], [move("b", 0, 9)]);
    expect(clean.conflicts).toEqual([]);
    const { out } = await drive(session, { entities: clean, tables: emptyTables() }, []);
    expect(out!.entities).toBe(clean);
    expect(echoes.join(" ")).not.toContain("conflict");
  });
});

function emptyTables(): TableMerge {
  return { merged: [], removed: [], conflicts: [] };
}
function emptyMerge(): Merge {
  return { merged: [], removed: [], conflicts: [], regenerate: [] };
}
