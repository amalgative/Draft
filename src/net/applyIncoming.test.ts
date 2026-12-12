import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { VersionLog, TRUNK, tableRowOf, type Delta } from "../engine/version/versionLog";
import { DraftTransport } from "./draftTransport";
import { applyIncoming } from "./applyIncoming";
import type { DraftClientMsg, DraftLogEntry } from "./draftWire";
import { makeLine } from "../engine/scene/entity";
import { newLayer } from "../engine/scene/layer";
import { pt } from "../engine/geometry/vec";

/**
 * A peer's work reaching the DRAWING (§18.5) — the piece that makes the transport a
 * feature rather than a mechanism.
 *
 * ⚠ **Driven through the real `DraftTransport`**, with only `send` faked. A test that
 * built an `Incoming` by hand would prove the applier works and nothing about whether
 * the transport ever hands it one of the right shape — which is exactly the gap that
 * let `mergeChains` sit callerless for two slices.
 */

const line = (id: string, y: number) => makeLine(id, pt(0, y), pt(10, y), "0");
const add = (id: string, y = 0): Delta => ({
  label: "Line", time: 0, author: "", before: [], after: [line(id, y)],
});
const move = (id: string, from: number, to: number): Delta => ({
  label: "Move", time: 0, author: "", before: [line(id, from)], after: [line(id, to)],
});
/**
 * A layer step built through `tableRowOf` — **the same producer a real command
 * uses**.
 *
 * ⚠ This was hand-written at first, as `{ color, frozen }` and nothing else, and the
 * "an existing layer is not rewritten" test failed against correct code: a real row
 * carries seven fields, so the hand-made one was never identical to anything the
 * drawing held. A fixture that no producer would emit tests a wire nobody speaks.
 */
const layerStep = (name: string, color: string): Delta => ({
  label: "Layer", time: 0, author: "", before: [], after: [],
  tables: { before: [], after: [tableRowOf("layer", { ...newLayer(name), color })] },
});

function rig() {
  const drawing = new Drawing("d", "D");
  const history = new History();
  const versions = new VersionLog();
  const sent: DraftClientMsg[] = [];
  const results: ReturnType<typeof applyIncoming>[] = [];
  const t = new DraftTransport(versions, {
    onIncoming: (i) => {
      const r = applyIncoming(drawing, history, versions, i);
      results.push(r);
      return r.applied;
    },
  });
  const go = () => {
    t.connect("me", (m) => sent.push(m));
    for (const b of versions.branches()) {
      t.receive({ t: "draftLog", branch: b.name, entries: [], head: 0 });
    }
  };
  const deliver = (deltas: Delta[], from = "them", startSeq = 1) =>
    t.receive({
      t: "draftLog",
      branch: TRUNK,
      head: startSeq + deltas.length - 1,
      entries: deltas.map(
        (delta, i): DraftLogEntry => ({ seq: startSeq + i, branch: TRUNK, delta, clientId: from }),
      ),
    });
  const ids = () => [...drawing.all()].map((e) => e.id).sort();
  return { drawing, history, versions, t, sent, results, go, deliver, ids };
}

describe("⚠⚠ a peer's work reaches the drawing", () => {
  it("their line appears", () => {
    const { go, deliver, ids, results } = rig();
    go();
    deliver([add("theirs", 5)]);
    expect(ids()).toEqual(["theirs"]);
    expect(results[0].applied).toBe(true);
  });

  it("and lands in this drawing's HISTORY, so VDIFF and VRESTORE can see it", () => {
    // ⚠ Their deltas, not the merged step. What happened is what each drafter did;
    // a history holding only this client's reconciliation would describe work nobody
    // performed, and `VRESTORE` could not go back to a point either drafter knows.
    const { go, deliver, versions } = rig();
    go();
    deliver([add("theirs", 5)]);
    expect(versions.deltas().some((d) => d.after[0]?.id === "theirs")).toBe(true);
  });

  it("⚠⚠ is NOT pushed back at them", () => {
    // The echo loop. `append` notifies the transport, which flushes, which would send
    // the peer's own line back — where it would be appended again, fanned out again,
    // and applied again. `appendShared` advances the mark before the watchers run.
    const { go, deliver, sent, versions } = rig();
    go();
    sent.length = 0;
    deliver([add("theirs", 5)]);
    expect(sent.filter((m) => m.t === "draftPush"), "nothing echoed").toEqual([]);
    expect(versions.unshared(TRUNK), "and nothing left waiting to be").toEqual([]);
  });

  it("one undoable step, whatever it took to get there", () => {
    const { go, deliver, ids, history } = rig();
    go();
    deliver([add("a"), add("b", 5), add("c", 9)]);
    expect(ids()).toEqual(["a", "b", "c"]);
    history.undo();
    expect(ids(), "one Ctrl+Z").toEqual([]);
  });

  it("a run that creates and then moves an entity lands it ONCE, in its final state", () => {
    // ⚠ The net, not a replay. Applying two writes in order would work, but it makes
    // the undo entry claim an intermediate state the drafter never saw.
    const { go, deliver, drawing, ids } = rig();
    go();
    deliver([add("w1", 0), move("w1", 0, 9)]);
    expect(ids()).toEqual(["w1"]);
    expect((drawing.get("w1") as never as { a: { y: number } }).a.y).toBe(9);
  });

  it("an erase by a peer erases here", () => {
    const { go, deliver, drawing, ids } = rig();
    go();
    drawing.add(line("doomed", 0));
    deliver([{ label: "Erase", time: 0, author: "", before: [line("doomed", 0)], after: [] }]);
    expect(ids()).toEqual([]);
  });

  it("a peer's LAYER comes across, by name (§18.3)", () => {
    const { go, deliver, drawing } = rig();
    go();
    deliver([layerStep("WALLS", "#ff0000")]);
    expect(drawing.layer("WALLS"), "the layer table gained it").toBeDefined();
    expect(drawing.layer("WALLS")!.color).toBe("#ff0000");
  });

  it("⚠⚠ a peer's DELETED layer leaves here too", () => {
    // `netTablesOf` folded a deletion to `undefined` and then filtered it out, so
    // with no divergence a peer's deleted layer, style or sheet stayed in this
    // drawing for good. Found when a peer's MATERIAL delete did not arrive.
    const { go, deliver, drawing } = rig();
    drawing.addLayer({ ...newLayer("WALLS"), color: "#ff0000" });
    go();
    deliver([{
      label: "Delete layer", time: 0, author: "", before: [], after: [],
      tables: { before: [tableRowOf("layer", { ...newLayer("WALLS"), color: "#ff0000" })], after: [] },
    }]);
    expect(drawing.layer("WALLS"), "the peer deleted it").toBeUndefined();
  });
});

describe("divergence, applied", () => {
  it("offline work and a peer's clean merge both end up in the drawing", () => {
    // ⚠ Driven with the transport left mid-catch-up, which is where a real
    // reconnection sits when the answer arrives: this client's work is still
    // unshared, so it is `mine` and the merge is a real three-way.
    const { drawing, versions, t, sent, deliver, ids } = rig();
    drawing.add(line("mine", 0));
    versions.append(add("mine", 0));
    t.connect("me", (m) => sent.push(m));

    deliver([add("theirs", 5)]);
    expect(ids()).toEqual(["mine", "theirs"]);
  });

  it("⚠⚠ keeps BOTH sides of a per-property merge (§18.3)", () => {
    // **The property that separates a merge from taking the other side's copy**, and
    // the one no other test here could see: every clean case so far touched different
    // entities, where applying their deltas raw gives the same drawing. Here both
    // sides edited ONE wall — this drafter moved it to a layer, the peer moved it
    // along — which §18.3 says is not a conflict, because they changed different
    // PROPERTIES. Applying theirs raw would silently drop this drafter's layer change.
    const { drawing, versions, t, sent, deliver } = rig();
    drawing.addLayer(newLayer("WALLS"));
    drawing.add({ ...line("w1", 0), layerId: "WALLS" });
    versions.append({
      label: "Layer",
      time: 0,
      author: "",
      before: [line("w1", 0)],
      after: [{ ...line("w1", 0), layerId: "WALLS" }],
    });
    t.connect("me", (m) => sent.push(m));

    deliver([move("w1", 0, 9)]);

    const w1 = drawing.get("w1") as never as { a: { y: number }; layerId: string };
    expect(w1.a.y, "their move landed").toBe(9);
    expect(w1.layerId, "and this drafter's layer change survived it").toBe("WALLS");
  });

  it("⚠⚠ a CONFLICT changes nothing, and the work is asked for again", () => {
    // §18.4. The assertion that matters is not the count — it is that the drawing is
    // exactly where it was, since a half-applied merge is a state no command produced.
    const { drawing, versions, t, sent, deliver, results, ids } = rig();
    drawing.add(line("w1", 5));
    versions.append(move("w1", 0, 5));
    t.connect("me", (m) => sent.push(m));

    deliver([move("w1", 0, 9)]);
    expect(results[0].applied).toBe(false);
    expect(results[0].conflicts).toBe(1);
    expect(ids()).toEqual(["w1"]);
    expect((drawing.get("w1") as never as { a: { y: number } }).a.y, "still where this drafter put it").toBe(5);

    // And the transport did not move on: the next pull asks for them again.
    sent.length = 0;
    t.pull();
    expect(sent).toEqual([{ t: "draftPull", branch: TRUNK, since: 0 }]);
  });

  it("⚠ a conflicted frame leaves the drawing's HISTORY alone too", () => {
    // Recording deltas that were not applied would make the log disagree with the
    // drawing — and `VRESTORE` restores from the log.
    const { drawing, versions, t, sent, deliver } = rig();
    drawing.add(line("w1", 5));
    versions.append(move("w1", 0, 5));
    t.connect("me", (m) => sent.push(m));
    const before = versions.length;

    deliver([move("w1", 0, 9)]);
    expect(versions.length).toBe(before);
  });
});

describe("the idle cases", () => {
  it("work this drawing already has is applied without a step", () => {
    const { drawing, go, deliver, results, history } = rig();
    drawing.add(line("same", 0));
    go();
    deliver([add("same", 0)]);
    expect(results[0].applied, "accounted for, or it is asked for forever").toBe(true);
    expect(results[0].written).toBe(0);
    expect(history.canUndo(), "and no empty undo entry").toBe(false);
  });

  it("an existing layer of the same value is not rewritten", () => {
    const { drawing, go, deliver, history } = rig();
    drawing.addLayer({ ...newLayer("WALLS"), color: "#ff0000" });
    go();
    deliver([layerStep("WALLS", "#ff0000")]);
    expect(drawing.layer("WALLS")!.color).toBe("#ff0000");
    expect(history.canUndo()).toBe(false);
  });
});

/**
 * §9's PAPER SPACE, arriving from a peer.
 *
 * ⚠⚠ **Every one of these failed before `applyIncoming` passed a spaces map, and
 * none of the 26 tests beside them noticed.** `RestoreCommand` grew that parameter
 * when a restore was caught putting a sheet's title block into the middle of the
 * building; `VRESTORE` and `VMERGE` were given it and this caller was not. `Delta`
 * carried `space` correctly, `DraftDeltaSchema` carried it correctly, the store kept
 * it — and the applier dropped it, so **every peer received paper-space geometry into
 * their MODEL.**
 *
 * ⚠ Found by running the two real halves together after the wire changed, not by any
 * test here. What was missing was a READER: `Delta.space` had a writer, a wire, a
 * store and a restore path, and the one path a second person's drawing travels was
 * not among them.
 */
describe("⚠⚠ a peer's SHEET geometry lands on the sheet, not in the model", () => {
  /** A sheet's own row, as `layoutCommands.ts` builds one — `ref` included. */
  const sheetStep = (name: string, ref: string): Delta => ({
    label: "Add sheet", time: 0, author: "", before: [], after: [],
    tables: {
      before: [],
      after: [{ ...tableRowOf("layout", { id: ref, name, paper: { width: 36, height: 24 } }), ref }],
    },
  });
  const onSheet = (id: string, space: string): Delta => ({ ...add(id, 3), space });

  it("a sheet and its geometry, in one delivery", () => {
    const { drawing, go, deliver } = rig();
    go();
    deliver([sheetStep("Plan", "layout:9"), onSheet("titleblock", "layout:9")]);
    const plan = drawing.layoutByName("Plan");
    expect(plan, "the sheet itself did not arrive").toBeDefined();
    expect([...plan!.space.all()].map((e) => e.id)).toEqual(["titleblock"]);
    expect([...drawing.modelSpace().all()], "it went into the model").toEqual([]);
  });

  it("⚠ and the peer's handle is translated through `ref`, not trusted", () => {
    // The sheet exists here already, under a DIFFERENT handle — two drafters who both
    // added "Plan" added one sheet (§18.3), and each drawing minted its own id.
    const { drawing, go, deliver } = rig();
    const mine = drawing.addLayout("Plan", { width: 36, height: 24 });
    expect(mine.id, "the rig must not hand out the peer's handle by luck").not.toBe("layout:9");
    go();
    deliver([sheetStep("Plan", "layout:9"), onSheet("titleblock", "layout:9")]);
    expect([...drawing.layoutByName("Plan")!.space.all()].map((e) => e.id)).toEqual(["titleblock"]);
    expect(drawing.layouts().filter((l) => l.name === "Plan").length, "one sheet, not two").toBe(1);
  });

  it("⚠ an unresolvable handle goes to the MODEL, never to whatever is on screen", () => {
    // No table row names `layout:9`, so nothing can say which sheet it meant.
    // `addManyTo` answers an unknown space with the ACTIVE one, which would drop a
    // peer's geometry onto whichever sheet this drafter happened to be standing on.
    const { drawing, go, deliver } = rig();
    const sheet = drawing.addLayout("Elevation", { width: 36, height: 24 });
    drawing.setActiveSpace(sheet.id);
    go();
    deliver([onSheet("orphan", "layout:9")]);
    expect([...drawing.modelSpace().all()].map((e) => e.id)).toEqual(["orphan"]);
    expect([...sheet.space.all()], "it landed on the open sheet").toEqual([]);
  });

  it("⚠ a peer's edit does NOT move an entity between spaces", () => {
    // `space` says where the command RAN on the sender. Nothing in this application
    // moves an entity between spaces, so an incoming edit to something already here
    // must leave it where it is.
    const { drawing, go, deliver } = rig();
    const sheet = drawing.addLayout("Plan", { width: 36, height: 24 });
    drawing.addManyTo(sheet.id, [line("w1", 0)]);
    go();
    deliver([{ ...move("w1", 0, 9), space: undefined }]);
    expect([...sheet.space.all()].map((e) => e.id), "dragged into the model").toEqual(["w1"]);
    expect([...drawing.modelSpace().all()]).toEqual([]);
  });

  it("⚠ a MODEL-space delta still reaches the model while a sheet is open", () => {
    // The vacuity guard for the three above: absence of `space` means the model, and
    // it has to keep meaning that.
    const { drawing, go, deliver } = rig();
    const sheet = drawing.addLayout("Plan", { width: 36, height: 24 });
    drawing.setActiveSpace(sheet.id);
    go();
    deliver([sheetStep("Plan2", "layout:9"), add("wall", 0)]);
    expect([...drawing.modelSpace().all()].map((e) => e.id)).toEqual(["wall"]);
    expect([...sheet.space.all()]).toEqual([]);
  });
});

/**
 * ⚠⚠ **A step that merely ABSORBED peers' work is not new work; one that DECIDED
 * something is.** Both go through `applyIncoming`, and telling them apart is the
 * difference between a room that settles and one that never stops talking.
 *
 * Measured live before this existed: every client republished whatever it received —
 * `applyIncoming`'s `RestoreCommand` is appended through the session's `onExecuted`
 * seam as an ordinary `append`, which notifies the transport, which flushes. It
 * normally terminated because the second application was a no-op; when two sides
 * alternated between values it never was. **593 room entries for two real edits**,
 * converging on the version the drafter had REJECTED.
 */
describe("what an application says back to the room", () => {
  const ROOM = "doc:p/d";

  /**
   * ⚠ The REAL transport with a fake `send`, because `unshared` is the wrong probe:
   * `recordShared` marks the whole chain a moment later, so a delta that WAS pushed
   * looks identical afterwards to one that never was. What matters is whether the
   * transport got the chance, and only the transport can answer that.
   */
  function wired() {
    const drawing = new Drawing("d", "D");
    const versions = new VersionLog();
    /**
     * ⚠ The `history` -> `versions` seam wired by hand, because it is
     * `CommandSession`'s and a bare `History` has NO subscriber — `applyIncoming`'s
     * `RestoreCommand` would reach the log through nobody, and both tests below would
     * pass by measuring an append that never happened. Same three lines the session's
     * constructor uses.
     */
    const history = new History();
    history.onExecuted((d, label) =>
      versions.append({
        label, time: 0, author: "", before: d.before, after: d.after,
        ...(d.tables ? { tables: d.tables } : {}),
      }),
    );
    const sent: DraftClientMsg[] = [];
    const t = new DraftTransport(versions, { onIncoming: () => true }, ROOM);
    t.connect("me", (m) => sent.push(m));
    t.receive({ t: "draftLog", branch: TRUNK, entries: [], head: 0 }); // release the hold
    sent.length = 0;
    return { drawing, history, versions, sent };
  }

  it("⚠⚠ absorbing a peer's work says NOTHING back", () => {
    const { drawing, history, versions, sent } = wired();
    // Nothing of this drawing's own is outstanding, so there is no divergence and
    // `merge` is null — every peer computes this from the same deltas.
    applyIncoming(drawing, history, versions, {
      branch: TRUNK, room: ROOM, theirs: [add("e1", 3)], merge: null,
    });
    expect([...drawing.modelSpace().all()].map((e) => e.id), "it did not apply").toEqual(["e1"]);
    expect(
      sent.filter((m) => m.t === "draftPush"),
      "absorbing a peer's line sent it straight back",
    ).toEqual([]);
  });

  it("⚠⚠ but a RECONCILIATION is published, because it exists nowhere else", () => {
    /**
     * The drafter's answer to a disagreement. Suppressing this too was measured and it
     * stopped the storm by losing the answer: room head 3 rather than 593, and the
     * peer left holding the version the drafter had rejected.
     */
    const { drawing, history, versions, sent } = wired();
    drawing.addMany([line("w1", 0)]);
    const r = applyIncoming(drawing, history, versions, {
      branch: TRUNK, room: ROOM, theirs: [move("w1", 0, 5)],
      merge: {
        entities: { merged: [line("w1", 5)], conflicts: [], removed: [], regenerate: [] },
        tables: { merged: [], conflicts: [], removed: [] },
      },
    });
    expect(r.applied).toBe(true);
    expect(
      sent.filter((m) => m.t === "draftPush").length,
      "the drafter's decision reached nobody",
    ).toBeGreaterThan(0);
  });
});
