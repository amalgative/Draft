import { describe, expect, it } from "vitest";
import {
  AUTOSAVE_DEFAULT_MINUTES,
  Autosaver,
  autosaveInterval,
  type AutosaveDoc,
} from "./autosave";
import type { RecoveryCopy, RecoveryEntry, RecoveryStore } from "./recoveryStore";

/**
 * §13.3's scheduler, rule by rule, against a store that records every call.
 *
 * ⚠ The documents are plain objects whose fields the test moves by hand, so each
 * case says exactly which of `modified`, `editCount` and `idle` it is about —
 * the scheduler reads nothing else.
 */

const MIN = 60_000;

class Recorder implements RecoveryStore {
  readonly pathsAreFiles = true;
  readonly calls: string[] = [];
  readonly copies = new Map<string, RecoveryCopy>();
  failWrites = false;
  /** When set, a write STARTS and then waits for the test to let it finish. */
  gate: Promise<void> | null = null;
  async write(key: string, copy: RecoveryCopy): Promise<void> {
    if (this.failWrites) throw new Error("disk full");
    this.calls.push(`write ${key}`);
    if (this.gate) await this.gate;
    this.copies.set(key, copy);
  }
  async delete(key: string): Promise<void> {
    this.calls.push(`delete ${key}`);
    this.copies.delete(key);
  }
  async list(): Promise<RecoveryEntry[]> {
    return [];
  }
  async read(): Promise<{ doc: string; versions: string | null }> {
    throw new Error("unused");
  }
  async discard(): Promise<void> {}
}

interface Doc {
  key: string;
  filePath?: string | null;
  modified: boolean;
  editCount: number;
  idle: boolean;
}

function rig(opts: { minutes?: unknown; enabled?: boolean } = {}) {
  const store = new Recorder();
  let now = 0;
  const docs: Doc[] = [];
  const settings = { enabled: opts.enabled ?? true, minutes: opts.minutes ?? 10 };
  const reports: unknown[] = [];
  const saver = new Autosaver({
    store,
    docs: () =>
      docs.map(
        (d): AutosaveDoc => ({
          ...d,
          label: d.key,
          filePath: d.filePath ?? null,
          snapshot: () => ({ doc: `${d.key}@${d.editCount}`, versions: null }),
        }),
      ),
    settings: () => settings,
    now: () => now,
    report: (e) => reports.push(e),
  });
  const edit = (d: Doc) => {
    d.modified = true;
    d.editCount++;
    saver.observe();
  };
  return {
    store,
    docs,
    saver,
    settings,
    reports,
    edit,
    at: (ms: number) => {
      now = ms;
    },
    add: (key: string): Doc => {
      const d = { key, modified: false, editCount: 0, idle: true };
      docs.push(d);
      return d;
    },
  };
}

describe("§13.3 autosave — dirty and clean", () => {
  it("a CLEAN drawing is never copied, however long it sits", async () => {
    const r = rig();
    r.add("d1");
    r.at(60 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual([]);
  });

  it("a dirty drawing is copied once the interval has passed since its FIRST change", async () => {
    const r = rig();
    const d = r.add("d1");
    r.at(1 * MIN);
    r.edit(d);
    r.at(10 * MIN);
    await r.saver.tick();
    expect(r.store.calls, "copied before ten minutes of unsaved work").toEqual([]);
    r.at(11 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1"]);
    expect(r.store.copies.get("d1")!.doc).toBe("d1@1");
  });

  it("the interval runs from the first change, not the latest — steady work is still copied", async () => {
    const r = rig();
    const d = r.add("d1");
    for (let m = 0; m <= 12; m++) {
      r.at(m * MIN);
      r.edit(d);
      await r.saver.tick();
    }
    expect(r.store.calls).toEqual(["write d1"]);
  });

  it("an UNCHANGED state is not rewritten; a changed one is, an interval later", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.at(10 * MIN);
    await r.saver.tick();
    r.at(40 * MIN);
    await r.saver.tick();
    expect(r.store.calls, "an unchanged drawing was rewritten").toEqual(["write d1"]);
    r.at(41 * MIN);
    r.edit(d);
    r.at(50 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1"]);
    r.at(51 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1", "write d1"]);
    expect(r.store.copies.get("d1")!.doc).toBe("d1@2");
  });

  it("a SAVE (modified goes false) deletes the copy — and only once", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.at(10 * MIN);
    await r.saver.tick();
    d.modified = false;
    await r.saver.sync();
    await r.saver.sync();
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1", "delete d1"]);
    expect(r.saver.holds("d1")).toBe(false);
  });

  it("after a save the clock restarts from the next change", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.at(10 * MIN);
    await r.saver.tick();
    d.modified = false;
    await r.saver.sync();
    r.at(15 * MIN);
    r.edit(d);
    r.at(24 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1", "delete d1"]);
    r.at(25 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1", "delete d1", "write d1"]);
  });

  it("a CLOSED drawing's copy is deleted; a clean one never had a copy to delete", async () => {
    const r = rig();
    const a = r.add("d1");
    r.add("d2");
    r.edit(a);
    r.at(10 * MIN);
    await r.saver.tick();
    r.docs.splice(0, 2);
    await r.saver.sync();
    expect(r.store.calls).toEqual(["write d1", "delete d1"]);
  });

  it("a sync never WRITES, even when a copy is due", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.at(30 * MIN);
    await r.saver.sync();
    expect(r.store.calls).toEqual([]);
  });
});

describe("§13.3 autosave — the interval", () => {
  it("SAVETIME's minutes set it", async () => {
    const r = rig({ minutes: 2 });
    const d = r.add("d1");
    r.edit(d);
    r.at(2 * MIN - 1);
    await r.saver.tick();
    expect(r.store.calls).toEqual([]);
    r.at(2 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1"]);
  });

  it("a changed setting is read at the next tick, not the next launch", async () => {
    const r = rig({ minutes: 60 });
    const d = r.add("d1");
    r.edit(d);
    r.at(5 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual([]);
    r.settings.minutes = 5;
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1"]);
  });

  it("a hand-edited interval is clamped, never trusted", () => {
    expect(autosaveInterval(10)).toBe(10 * MIN);
    expect(autosaveInterval(0)).toBe(1 * MIN);
    expect(autosaveInterval(-5)).toBe(1 * MIN);
    expect(autosaveInterval(1e9)).toBe(120 * MIN);
    expect(autosaveInterval("ten")).toBe(AUTOSAVE_DEFAULT_MINUTES * MIN);
    expect(autosaveInterval(Number.NaN)).toBe(AUTOSAVE_DEFAULT_MINUTES * MIN);
    expect(autosaveInterval(undefined)).toBe(AUTOSAVE_DEFAULT_MINUTES * MIN);
  });
});

describe("§13.3 autosave — never mid-gesture", () => {
  it("a due copy WAITS while a command is running, and follows the moment it ends", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    d.idle = false;
    r.at(20 * MIN);
    await r.saver.tick();
    expect(r.store.calls, "a copy was taken mid-command").toEqual([]);
    d.idle = true;
    r.at(20 * MIN + 15_000);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1"]);
  });

  it("one busy drawing does not hold up another", async () => {
    const r = rig();
    const a = r.add("d1");
    const b = r.add("d2");
    r.edit(a);
    r.edit(b);
    a.idle = false;
    r.at(10 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d2"]);
  });
});

describe("§13.3 autosave — the switch", () => {
  it("OFF writes nothing", async () => {
    const r = rig({ enabled: false });
    const d = r.add("d1");
    r.edit(d);
    r.at(60 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual([]);
  });

  it("turning it OFF deletes this run's copies; ON again copies an interval later", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.at(10 * MIN);
    await r.saver.tick();
    r.settings.enabled = false;
    await r.saver.sync();
    expect(r.store.calls).toEqual(["write d1", "delete d1"]);
    r.settings.enabled = true;
    r.at(11 * MIN);
    await r.saver.tick();
    expect(r.store.calls, "switched back on and copied at once").toEqual(["write d1", "delete d1"]);
    r.at(21 * MIN);
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1", "delete d1", "write d1"]);
  });
});

describe("§13.3 autosave — failures and ordering", () => {
  it("a failed write is reported ONCE per run of failures, and retried", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.store.failWrites = true;
    for (let m = 10; m < 13; m++) {
      r.at(m * MIN);
      await r.saver.tick();
    }
    expect(r.reports).toHaveLength(1);
    expect(r.saver.holds("d1")).toBe(false);
    r.store.failWrites = false;
    await r.saver.tick();
    expect(r.store.calls).toEqual(["write d1"]);
    expect(r.saver.holds("d1")).toBe(true);
  });

  it("⛔ tick, sync, flush and writeNow NEVER reject — the runtime's `void-safe` claims rest on this", async () => {
    const reports: unknown[] = [];
    const store = new Recorder();
    store.failWrites = true;
    store.delete = async () => {
      throw new Error("delete failed");
    };
    const docs: AutosaveDoc[] = [
      {
        key: "d1",
        modified: true,
        editCount: 1,
        idle: true,
        label: "d1",
        filePath: null,
        snapshot: () => {
          throw new Error("serializer threw");
        },
      },
    ];
    let now = 0;
    const saver = new Autosaver({
      store,
      docs: () => docs,
      settings: () => ({ enabled: true, minutes: 1 }),
      now: () => now,
      report: (e) => reports.push(e),
    });
    now = 5 * MIN;
    await expect(saver.tick()).resolves.toBeUndefined();
    await expect(saver.flush()).resolves.toBe(0);
    await expect(saver.writeNow("d1")).resolves.toBe(false);
    // And a throwing SETTINGS read — the one dependency no attempt wraps.
    const broken = new Autosaver({
      store,
      docs: () => docs,
      settings: () => {
        throw new Error("settings unreadable");
      },
      now: () => now,
      report: (e) => reports.push(e),
    });
    await expect(broken.tick()).resolves.toBeUndefined();
    await expect(broken.sync()).resolves.toBeUndefined();
    await expect(broken.flush()).resolves.toBe(0);
    await expect(broken.writeNow("d1")).resolves.toBe(false);
    expect(reports.length, "a failure was swallowed without being reported").toBeGreaterThan(0);
  });

  it("a save during an in-flight write ends with NO copy — the queue keeps the order", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    r.at(10 * MIN);
    let release!: () => void;
    r.store.gate = new Promise((ok) => (release = ok));
    const writing = r.saver.tick();
    // Let the write START, then save while it is still awaiting the store.
    // ⚠ BOUNDED: a scheduler that never starts the write must FAIL here, not
    // spin for ever — found when a mutant hung the suite instead of failing it.
    for (let i = 0; i < 1000 && !r.store.calls.length; i++) await Promise.resolve();
    expect(r.store.calls, "the write never started").toEqual(["write d1"]);
    d.modified = false;
    const syncing = r.saver.sync();
    release();
    await Promise.all([writing, syncing]);
    expect(r.store.calls).toEqual(["write d1", "delete d1"]);
    expect(r.store.copies.size).toBe(0);
  });

  it("writeNow copies at once, whatever the interval, and says whether it holds one", async () => {
    const r = rig();
    const d = r.add("d1");
    r.edit(d);
    expect(await r.saver.writeNow("d1")).toBe(true);
    expect(r.store.calls).toEqual(["write d1"]);
    // ⚠ With the switch OFF there is nothing to hold, and the policy is met.
    r.settings.enabled = false;
    const e = r.add("d2");
    r.edit(e);
    expect(await r.saver.writeNow("d2")).toBe(true);
    expect(r.store.copies.has("d2")).toBe(false);
    // And a failed write is NOT reported as held.
    r.settings.enabled = true;
    r.store.failWrites = true;
    const f = r.add("d3");
    r.edit(f);
    expect(await r.saver.writeNow("d3")).toBe(false);
  });
});

describe("§13.3 autosave — the browser's hidden-tab trigger (W2's rule, now the one scheduler's)", () => {
  it("flush copies every changed dirty drawing NOW — past the interval AND a running command", async () => {
    const r = rig();
    const a = r.add("d1");
    const b = r.add("d2");
    r.add("clean");
    r.edit(a);
    r.edit(b);
    b.idle = false;
    r.at(1_000);
    expect(await r.saver.flush()).toBe(2);
    expect(r.store.calls.sort()).toEqual(["write d1", "write d2"]);
    // …and not twice for the same state.
    expect(await r.saver.flush()).toBe(0);
  });

  it("flush still deletes a saved drawing's copy", async () => {
    const r = rig();
    const a = r.add("d1");
    r.edit(a);
    await r.saver.flush();
    a.modified = false;
    await r.saver.flush();
    expect(r.store.calls).toEqual(["write d1", "delete d1"]);
  });

  it("OFF means off for the flush too", async () => {
    const r = rig({ enabled: false });
    r.edit(r.add("d1"));
    expect(await r.saver.flush()).toBe(0);
    expect(r.store.calls).toEqual([]);
  });
});

describe("§13.3 autosave — what a copy says about itself", () => {
  it("records when it was taken, that it is an autosave, and when the drawing was last saved", async () => {
    const r = rig();
    const a = r.add("d1");
    a.filePath = "/work/plan.amdr";
    r.at(5_000);
    r.saver.observe(); // opened clean from a file: last saved = now
    r.at(9_000);
    r.edit(a);
    await r.saver.flush();
    const meta = r.store.copies.get("d1")!.meta;
    expect(meta).toEqual({
      label: "d1",
      originalPath: "/work/plan.amdr",
      autosavedAt: 9_000,
      lastSavedAt: 5_000,
      origin: "autosave",
    });
  });

  it("a SAVE moves the last-saved time; a never-saved drawing says null", async () => {
    const r = rig();
    const a = r.add("d1");
    const b = r.add("d2");
    r.edit(a);
    r.edit(b);
    r.at(7_000);
    a.modified = false;
    r.saver.observe();
    r.at(8_000);
    r.edit(a);
    await r.saver.flush();
    expect(r.store.copies.get("d1")!.meta.lastSavedAt).toBe(7_000);
    expect(r.store.copies.get("d2")!.meta.lastSavedAt).toBeNull();
  });
});
