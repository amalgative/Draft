import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SAVE, and the version log it writes beside the drawing (`plan.md` 7.1b).
 *
 * ⚠⚠ **Written to reproduce a defect a SECOND WAY, and it found a worse one.**
 * `branches.test.ts` showed `VersionLog.snapshots()` returning `undefined` on a
 * freshly cut branch — `createBranch` set the delta and mark lists and not the
 * snapshot one. That reads like a unit-test detail. It is not: `saveTo` calls
 * `nearestSnapshot` on EVERY save, so the throw lands inside its `try`, and
 * `amdrWrite` has already run by then. The drafter's observable result was
 *
 *   - the drawing blob written to disk,
 *   - the version log NOT written,
 *   - `markSaved()` never reached, so the title still says unsaved,
 *   - and "Save failed: TypeError: …" on the command line.
 *
 * A half-written file, after cutting a branch. The tests below drive the real
 * `saveCommand`, so they fail if that seam ever reopens from either end.
 */

const written: { path: string; doc: string }[] = [];
const versionCalls: { path: string; json: string }[] = [];
/** Every IPC call SAVE made, in order — W2's delivery must come last. */
const order: string[] = [];

vi.mock("../../ipc/commands", () => ({
  amdrWrite: vi.fn(async (path: string, doc: string) => {
    written.push({ path, doc });
    order.push("write");
  }),
  amdrAppendVersions: vi.fn(async (path: string, json: string) => {
    versionCalls.push({ path, json });
    order.push("versions");
  }),
  amdrDeliver: vi.fn(async () => {
    order.push("deliver");
  }),
  amdrRead: vi.fn(async () => null),
  amdrReadVersions: vi.fn(async () => null),
  pickDrawing: vi.fn(async () => null),
  pickSaveDrawing: vi.fn(async () => null),
}));

import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { saveCommand, SNAPSHOT_EVERY } from "./fileCommands";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { TRUNK } from "../../engine/version/versionLog";

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.filePath = "/tmp/test.amdr";
  const echoed: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text: string) => echoed.push(text),
  });
  return { drawing, session, echoed };
}

beforeEach(() => {
  written.length = 0;
  versionCalls.length = 0;
  order.length = 0;
});

describe("SAVE writes the log beside the drawing", () => {
  it("⚠⚠ DELIVERS last — after the log, so the file handed over carries its history (W2)", async () => {
    // In a browser `amdrDeliver` is the download. Fired between the two writes,
    // it would hand the drafter a file with no version log in it — and on the
    // desktop, where it does nothing, no other test could notice the order.
    const { session, drawing } = harness();
    drawing.add(makeLine("e1", pt(0, 0), pt(10, 0), "0"));
    await session.run(saveCommand);
    expect(order).toEqual(["write", "versions", "deliver"]);
    expect(drawing.modified, "saved only once delivered").toBe(false);
  });

  it("writes both halves, in two calls", () => {
    // ⚠ Two calls and not one, and it must stay that way: `amdrWrite` rewrites the
    // document and both indexed tables WHOLE, while the log is append-only. One
    // call doing both is one bug away from truncating a drawing's history.
    const { session, echoed } = harness();
    return session.run(saveCommand).then(() => {
      expect(written).toHaveLength(1);
      expect(versionCalls).toHaveLength(1);
      expect(echoed.join("\n")).toContain("Saved to /tmp/test.amdr");
    });
  });

  it("⚠⚠ still saves after a branch is cut", async () => {
    // THE REPRODUCTION. Before the fix this echoed "Save failed: TypeError:
    // this.snaps is not iterable" — after `amdrWrite` had already run.
    const { session, drawing, echoed } = harness();
    drawing.add(makeLine("e1", pt(0, 0), pt(10, 0), "0"));
    expect(session.versions.createBranch("wip")).not.toBeNull();
    expect(session.versions.checkout("wip")).toBe(true);

    await session.run(saveCommand);

    expect(echoed.join("\n")).not.toContain("Save failed");
    expect(versionCalls, "the log was written, not skipped past by a throw").toHaveLength(1);
    expect(drawing.modified, "and the drawing counts as saved").toBe(false);
  });

  it("and the payload names the branch the drawing is on", async () => {
    // The half a "did not throw" assertion cannot see: the save must carry the
    // branch registry and the head, or reopening puts the drafter back on the trunk.
    const { session } = harness();
    session.versions.createBranch("wip", "sam", 7);
    session.versions.checkout("wip");
    await session.run(saveCommand);

    const payload = JSON.parse(versionCalls[0].json);
    expect(payload.current).toBe("wip");
    expect(payload.branches.map((b: { name: string }) => b.name).sort()).toEqual([TRUNK, "wip"]);
  });

  it("a save on a fresh branch does not throw looking for a snapshot", async () => {
    // The narrow route, kept separate from the whole-command one so a regression
    // says which half broke. `captureSnapshotIfDue` asks `nearestSnapshot` first,
    // on every save, before it decides whether one is due.
    const { session } = harness();
    session.versions.createBranch("wip");
    session.versions.checkout("wip");
    expect(() => session.versions.nearestSnapshot(0)).not.toThrow();
    expect(session.versions.snapshots()).toEqual([]);
  });

  it("⚠ a snapshot is captured on work done, not on Ctrl+S", async () => {
    // The vacuity guard for the tests above: if a snapshot were never due, none of
    // this would exercise the snapshot path at all.
    const { session, drawing } = harness();
    for (let i = 0; i < SNAPSHOT_EVERY; i++) {
      const e = makeLine(`e${i}`, pt(i, 0), pt(i + 1, 0), "0");
      drawing.add(e);
      session.versions.append({ label: "Line", time: 0, author: "", before: [], after: [e] });
    }
    await session.run(saveCommand);
    expect(session.versions.snapshots()).toHaveLength(1);
    expect(session.versions.snapshots()[0].at).toBe(SNAPSHOT_EVERY);

    // A second save without drawing anything must not add a second one.
    await session.run(saveCommand);
    expect(session.versions.snapshots()).toHaveLength(1);
  });
});
