import { beforeEach, describe, expect, it } from "vitest";
import { amdrAppendVersions, amdrReadVersions } from "../ipc/commands";
import { resetWritten, writtenBytes } from "../ipc/browserFiles";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";
import { VersionLog, tableRowOf, type TableRecord } from "../engine/version/versionLog";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { UpdateMaterialCommand } from "../engine/commands/materialCommands";
import { RestoreCommand, currentTableRow } from "../engine/commands/restoreCommand";
import { newMaterial } from "../engine/scene/materialEdit";

/**
 * The version log surviving a reopen — `plan.md` 7.1b.
 *
 * ⚠⚠ **This exercises the BROWSER half of the seam, and says so.** The desktop
 * path is `amdr_append_versions` in Rust, against SQLite; there is no Tauri
 * runtime in vitest, so what runs here is the browser branch — which since W2 is
 * the SAME SQLite tables written by `amdrSqlite.ts` (it was a hand-merged JSON log
 * in localStorage). Both halves are held to the SAME two properties — append-only
 * and idempotent on `seq` — because a drawing round-tripped through one and opened
 * in the other must not gain or lose history.
 *
 * ⚠ **`cargo check` is the gate for the Rust half** and it now RUNS in this
 * container once the GTK and WebKit dev packages are installed. It is green. What
 * it cannot tell anyone is whether the SQL is right, which is why the properties
 * below are written as claims about behaviour rather than about either
 * implementation.
 *
 * ⚠ **`src/io/amdrDesktopContract.test.ts` is the sibling gate** that fails when a
 * DTO field appears with nowhere to be written. The version log is deliberately NOT
 * a DTO field — it has its own tables and its own command, so that no future change
 * to the save path can shorten it by accident.
 */
/**
 * A minimal `localStorage`, because this suite runs in node and nothing else in it
 * needs one.
 *
 * ⚠ A stub rather than a jsdom environment: what is under test is `ipc/commands`'
 * own merge and key discipline, not a browser. Pulling a DOM in to reach four
 * methods would make every future reader wonder which part of it mattered.
 */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  get length(): number {
    return this.map.size;
  }
}
(globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();

const PATH = "/tmp/versioned.amdr";

const delta = (seq: number, label = "Move") => ({
  seq,
  label,
  time: 1000 + seq,
  author: "ada",
  data: { before: [{ id: `e${seq}` }], after: [{ id: `e${seq}`, moved: true }] },
});

beforeEach(() => {
  localStorage.clear();
  // ⚠ Since W2 the browser branch writes a real `.amdr` into the tab's file
  // store, which `localStorage.clear()` does not touch — without this, each
  // test would append to the file the previous one left.
  resetWritten();
});

describe("a drawing's version log across a reopen", () => {
  it("comes back after being written", async () => {
    await amdrAppendVersions(
      PATH,
      JSON.stringify({ deltas: [delta(1), delta(2)], marks: [] }),
    );
    const back = JSON.parse((await amdrReadVersions(PATH))!);
    expect(back.deltas.map((d: { seq: number }) => d.seq)).toEqual([1, 2]);
    // ⚠ The payload is opaque to both stores and must survive byte-identical.
    expect(back.deltas[0].data.after[0].moved).toBe(true);
  });

  it("⚠ APPENDS rather than replacing — the property the whole design rests on", async () => {
    await amdrAppendVersions(PATH, JSON.stringify({ deltas: [delta(1)], marks: [] }));
    await amdrAppendVersions(PATH, JSON.stringify({ deltas: [delta(2)], marks: [] }));
    const back = JSON.parse((await amdrReadVersions(PATH))!);
    // A second write that REPLACED would leave one delta, and the drawing's
    // history would silently be whatever the last save happened to hold.
    expect(back.deltas.map((d: { seq: number }) => d.seq)).toEqual([1, 2]);
  });

  it("is idempotent on seq, so re-sending the whole log stores each step once", async () => {
    const whole = JSON.stringify({ deltas: [delta(1), delta(2)], marks: [] });
    await amdrAppendVersions(PATH, whole);
    await amdrAppendVersions(PATH, whole);
    const back = JSON.parse((await amdrReadVersions(PATH))!);
    // ⚠ A duplicated delta is a duplicated EDIT: a drafter comparing two versions
    // would be shown work that happened once as though it happened twice.
    expect(back.deltas).toHaveLength(2);
  });

  it("keeps marks, keyed by position AND name", async () => {
    // ⚠ TWO appends, deliberately. The first write has nothing to merge with and
    // stores its payload verbatim, so a single call never exercises the merge at
    // all — which is exactly how the first version of this test passed while
    // keying marks on position alone.
    await amdrAppendVersions(
      PATH,
      JSON.stringify({ deltas: [], marks: [{ at: 2, name: "for review", time: 1, author: "ada" }] }),
    );
    await amdrAppendVersions(
      PATH,
      JSON.stringify({ deltas: [], marks: [{ at: 2, name: "issued", time: 2, author: "sam" }] }),
    );
    const back = JSON.parse((await amdrReadVersions(PATH))!);
    // ⚠ Two marks at ONE position is ordinary — `VersionLog.mark` says names are
    // not identifiers and two drafters both calling a point "for review" is normal.
    // Keying on position alone would silently drop one.
    expect(back.marks).toHaveLength(2);
    expect(back.marks.map((m: { name: string }) => m.name).sort()).toEqual([
      "for review",
      "issued",
    ]);
  });

  it("and the same mark sent twice is still stored once", async () => {
    // The other side of that key: idempotent, like the deltas.
    const mark = JSON.stringify({
      deltas: [],
      marks: [{ at: 2, name: "issued", time: 2, author: "sam" }],
    });
    await amdrAppendVersions(PATH, mark);
    await amdrAppendVersions(PATH, mark);
    expect(JSON.parse((await amdrReadVersions(PATH))!).marks).toHaveLength(1);
  });

  /**
   * ⚠⚠ **The FIRST write wins, not the last** — found by a W2 mutation: making
   * the mark insert `OR REPLACE` survived every case above, because each re-sent
   * an IDENTICAL row. A step already recorded is history; a re-send that differs
   * (a clock that moved, a renamed author) must not rewrite it.
   */
  it("⚠⚠ a step or mark RE-SENT DIFFERENTLY keeps what was recorded first", async () => {
    await amdrAppendVersions(
      PATH,
      JSON.stringify({ deltas: [delta(1, "Move")], marks: [{ at: 1, name: "issued", time: 10, author: "ada" }] }),
    );
    await amdrAppendVersions(
      PATH,
      JSON.stringify({ deltas: [delta(1, "Rewritten")], marks: [{ at: 1, name: "issued", time: 99, author: "eve" }] }),
    );
    const back = JSON.parse((await amdrReadVersions(PATH))!);
    expect(back.deltas.map((d: { label: string }) => d.label)).toEqual(["Move"]);
    expect(back.marks.map((m: { time: number; author: string }) => [m.time, m.author])).toEqual([[10, "ada"]]);
  });

  it("⚠⚠ a room's shared high-water mark only ever GROWS", async () => {
    // A stale smaller value moving it backwards would re-push shared work
    // (`version_shared` in `mod.rs`). Found by the same mutation run.
    const shared = (n: number) => JSON.stringify({ deltas: [delta(1)], marks: [], shared: [{ room: "r", branch: "main", n }] });
    await amdrAppendVersions(PATH, shared(5));
    await amdrAppendVersions(PATH, shared(3));
    expect(JSON.parse((await amdrReadVersions(PATH))!).shared).toEqual([{ room: "r", branch: "main", n: 5 }]);
    await amdrAppendVersions(PATH, shared(8));
    expect(JSON.parse((await amdrReadVersions(PATH))!).shared[0].n).toBe(8);
  });

  it("a drawing with no log reads as null rather than as an empty log", async () => {
    // The vacuity guard: if this returned an empty log, every assertion above
    // could pass against a store that never wrote anything.
    expect(await amdrReadVersions("/tmp/never-saved.amdr")).toBeNull();
  });

  it("the log is stored apart from the drawing, so a save cannot shorten it", async () => {
    await amdrAppendVersions(PATH, JSON.stringify({ deltas: [delta(1)], marks: [] }));
    // Its own TABLE, never inside the drawing's blob — read from the FILE's rows,
    // not through the reader, since W2 made the browser write the desktop format.
    const db = await nodeSqlEngine.open(writtenBytes(PATH)!);
    try {
      expect(db.all("SELECT seq FROM version_delta").map((r) => r.seq)).toEqual([1]);
      expect(db.all("SELECT key FROM document"), "a log append wrote drawing rows").toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe("a whole VersionLog through the store and back", () => {
  it("⚠⚠ the drawing's history survives a save and a reopen", async () => {
    // The claim `plan.md` 7.1b exists to make, end to end: log → serialize →
    // store → read → hydrate, and the diffs still answer the same questions.
    const line = makeLine("e1", pt(0, 0), pt(10, 0), "WALLS");
    const moved = { ...line, a: pt(5, 0) };
    const walls: TableRecord = { kind: "layer", name: "WALLS", value: { color: "#f00" } };

    const log = new VersionLog();
    log.append({ label: "Line", time: 1, author: "ada", before: [], after: [line] });
    const mark = log.mark("issued", "ada");
    log.append({ label: "Move", time: 2, author: "ada", before: [line], after: [moved] });
    log.append({
      label: "New layer",
      time: 3,
      author: "ada",
      before: [],
      after: [],
      tables: { before: [], after: [walls] },
    });

    await amdrAppendVersions(PATH, JSON.stringify(log.serialize()));
    const reopened = new VersionLog();
    reopened.hydrate(JSON.parse((await amdrReadVersions(PATH))!));

    expect(reopened.length).toBe(log.length);
    expect(reopened.marks()[0]!.name).toBe("issued");

    // The ENTITY half still answers "what changed since 'issued'".
    const diff = reopened.diff(mark.at);
    expect([...diff.keys()]).toEqual(["e1"]);
    expect(diff.get("e1")!.properties).toEqual(["a"]);

    // ⚠ And the TABLE half survives too — the part a reader is most likely to
    // drop, because it is optional on a Delta and absent from most of them.
    const tables = reopened.tableDiff(mark.at);
    expect([...tables.values()].map((c) => c.name)).toEqual(["WALLS"]);
    expect([...tables.values()][0]!.change).toBe("added");
  });

  it("⚠⚠ a MATERIAL edit survives a save and a reopen, keyed by its id, and restores", async () => {
    // Recorded by the real commands through the real seam, stored in the real
    // (browser) SQLite tables, read back into a fresh log — then VRESTORE's own
    // three calls run against the reopened history. Two materials share the name
    // `White`, so a reader that keyed them by name could not get this right.
    const drawing = new Drawing("d", "D");
    drawing.setMaterial(newMaterial("m-a", "White"));
    drawing.setMaterial(newMaterial("m-b", "White"));
    const history = new History();
    const log = new VersionLog();
    history.onExecuted((d, label) =>
      log.append({ label, time: 1, author: "ada", before: d.before, after: d.after, ...(d.tables ? { tables: d.tables } : {}) }),
    );
    const mark = log.mark("issued", "ada");
    history.execute(new UpdateMaterialCommand(drawing, "m-b", { name: "Chalk", shine: 7 }));

    await amdrAppendVersions(PATH, JSON.stringify(log.serialize()));
    const reopened = new VersionLog();
    reopened.hydrate(JSON.parse((await amdrReadVersions(PATH))!));

    const [c] = [...reopened.tableDiff(mark.at).values()];
    expect(c).toMatchObject({ kind: "material", name: "m-b", change: "changed", properties: ["name", "shine"] });

    const r = reopened.restoreTo(mark.at, (id) => drawing.get(id), (k, n) => currentTableRow(drawing, k, n));
    new RestoreCommand(drawing, r, { before: r.tables!.before, after: r.tables!.after }, "Restore").do();
    expect(drawing.material("m-b")).toEqual(newMaterial("m-b", "White"));
    expect(drawing.material("m-a")).toEqual(newMaterial("m-a", "White"));
  });

  it("hydrating REPLACES, so opening a drawing cannot splice two histories", async () => {
    const log = new VersionLog();
    log.append({ label: "A", time: 1, author: "", before: [], after: [makeLine("x", pt(0, 0), pt(1, 0), "0")] });
    await amdrAppendVersions(PATH, JSON.stringify(log.serialize()));

    const session = new VersionLog();
    session.append({ label: "leftover", time: 9, author: "", before: [], after: [makeLine("stale", pt(0, 0), pt(1, 0), "0")] });
    session.hydrate(JSON.parse((await amdrReadVersions(PATH))!));

    // ⚠ One step, not two. Merging the file's history into whatever the session
    // held would join two drawings' records with an invisible seam.
    expect(session.length).toBe(1);
    expect(session.deltas()[0]!.label).toBe("A");
  });

  it("a log restored from rows in ANY order comes back in seq order", async () => {
    const log = new VersionLog();
    for (const n of [1, 2, 3]) {
      log.append({ label: `S${n}`, time: n, author: "", before: [], after: [makeLine(`e${n}`, pt(0, 0), pt(1, 0), "0")] });
    }
    const payload = log.serialize();
    payload.deltas.reverse();
    const back = new VersionLog();
    back.hydrate(payload);
    // A version history read backwards is a drawing rebuilt wrong.
    expect(back.deltas().map((d) => d.label)).toEqual(["S1", "S2", "S3"]);
  });
});

describe("periodic snapshots — plan.md 7.1's SIZE escape hatch", () => {
  const line = (id: string, x: number) => makeLine(id, pt(x, 0), pt(x + 1, 0), "0");

  it("⚠⚠ answers what the drawing LOOKED LIKE at a step, which diffs cannot", () => {
    // The capability snapshots add. Before this the log produced DIFFS only — it
    // knew what each step changed and never what the drawing contained.
    const log = new VersionLog();
    log.append({ label: "A", time: 1, author: "", before: [], after: [line("e1", 0)] });
    log.addSnapshot({ at: 1, entities: [line("e1", 0)], tables: [] });
    log.append({ label: "B", time: 2, author: "", before: [], after: [line("e2", 5)] });
    log.append({ label: "C", time: 3, author: "", before: [line("e2", 5)], after: [] });

    expect(log.stateAt(2)!.entities.map((e) => e.id).sort()).toEqual(["e1", "e2"]);
    // ...and e2 was erased at step 3, so it is gone again.
    expect(log.stateAt(3)!.entities.map((e) => e.id)).toEqual(["e1"]);
  });

  it("⚠ returns NULL rather than guessing when no snapshot covers the position", () => {
    // Folding from nothing would produce a drawing consisting only of whatever
    // happened to be touched — which looks like a state and is not one.
    const log = new VersionLog();
    log.append({ label: "A", time: 1, author: "", before: [], after: [line("e1", 0)] });
    expect(log.stateAt(1)).toBeNull();
  });

  it("folds forward from the NEAREST snapshot, not the first", () => {
    const log = new VersionLog();
    for (let i = 1; i <= 4; i++) {
      log.append({ label: `S${i}`, time: i, author: "", before: [], after: [line(`e${i}`, i)] });
    }
    log.addSnapshot({ at: 1, entities: [line("e1", 1)], tables: [] });
    log.addSnapshot({ at: 3, entities: [line("e1", 1), line("e2", 2), line("e3", 3)], tables: [] });
    expect(log.nearestSnapshot(4)!.at).toBe(3);
    expect(log.stateAt(4)!.entities.map((e) => e.id).sort()).toEqual(["e1", "e2", "e3", "e4"]);
  });

  it("carries the NAME TABLES too, not just the geometry", () => {
    const walls = tableRowOf("layer", { id: "WALLS", name: "WALLS", color: "#f00" });
    const log = new VersionLog();
    log.append({ label: "A", time: 1, author: "", before: [], after: [line("e1", 0)] });
    log.addSnapshot({ at: 1, entities: [line("e1", 0)], tables: [walls] });
    log.append({
      label: "New layer", time: 2, author: "", before: [], after: [],
      tables: { before: [], after: [tableRowOf("layer", { id: "GRID", name: "GRID" })] },
    });
    expect(log.stateAt(2)!.tables.map((t) => t.name).sort()).toEqual(["GRID", "WALLS"]);
  });

  it("one snapshot per position — re-capturing REFRESHES rather than duplicating", () => {
    // Saving twice without drawing anything must not grow the file.
    const log = new VersionLog();
    log.addSnapshot({ at: 0, entities: [line("old", 0)], tables: [] });
    log.addSnapshot({ at: 0, entities: [line("new", 0)], tables: [] });
    expect(log.snapshots()).toHaveLength(1);
    expect(log.snapshots()[0]!.entities[0]!.id).toBe("new");
  });

  it("survives the store, and still answers the same question", async () => {
    const log = new VersionLog();
    log.append({ label: "A", time: 1, author: "", before: [], after: [line("e1", 0)] });
    log.addSnapshot({ at: 1, entities: [line("e1", 0)], tables: [] });
    await amdrAppendVersions(PATH, JSON.stringify(log.serialize()));

    const back = new VersionLog();
    back.hydrate(JSON.parse((await amdrReadVersions(PATH))!));
    expect(back.snapshots()).toHaveLength(1);
    expect(back.stateAt(1)!.entities.map((e) => e.id)).toEqual(["e1"]);
  });

  it("⚠ a snapshot does NOT shorten the log", async () => {
    // The claim that must never become true by accident. Every delta stays.
    const log = new VersionLog();
    for (let i = 1; i <= 3; i++) {
      log.append({ label: `S${i}`, time: i, author: "", before: [], after: [line(`e${i}`, i)] });
    }
    log.addSnapshot({ at: 3, entities: [], tables: [] });
    await amdrAppendVersions(PATH, JSON.stringify(log.serialize()));
    const back = JSON.parse((await amdrReadVersions(PATH))!);
    expect(back.deltas).toHaveLength(3);
  });
});
