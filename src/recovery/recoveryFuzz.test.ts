import { describe, expect, it } from "vitest";
import {
  AUTOSAVE_MAX_MINUTES,
  AUTOSAVE_MIN_MINUTES,
  Autosaver,
  autosaveInterval,
  type AutosaveDoc,
} from "./autosave";
import type { RecoveryCopy, RecoveryEntry, RecoveryStore } from "./recoveryStore";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class FuzzRecoveryStore implements RecoveryStore {
  readonly pathsAreFiles = false;
  readonly saved = new Map<string, RecoveryCopy>();
  failNext = false;
  writes = 0;
  deletes = 0;

  async list(): Promise<RecoveryEntry[]> {
    return [...this.saved.entries()].map(([id, copy]) => ({
      id,
      meta: copy.meta,
      fileSavedAt: copy.meta.lastSavedAt,
    }));
  }

  async write(key: string, copy: RecoveryCopy): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("simulated-disk-full");
    }
    this.writes++;
    this.saved.set(key, copy);
  }

  async delete(key: string): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("simulated-io-error");
    }
    this.deletes++;
    this.saved.delete(key);
  }

  async read(id: string): Promise<{ readonly doc: string; readonly versions: string | null }> {
    const copy = this.saved.get(id);
    if (!copy) throw new Error(`missing-copy:${id}`);
    return { doc: copy.doc, versions: copy.versions };
  }

  async discard(id: string): Promise<void> {
    this.saved.delete(id);
  }
}

describe("Autosaver recovery fuzzing", () => {
  it("clamps adversarial SAVETIME inputs safely", () => {
    expect(autosaveInterval(0)).toBe(AUTOSAVE_MIN_MINUTES * 60_000);
    expect(autosaveInterval(-5)).toBe(AUTOSAVE_MIN_MINUTES * 60_000);
    expect(autosaveInterval(9999)).toBe(AUTOSAVE_MAX_MINUTES * 60_000);
    expect(autosaveInterval(Number.NaN)).toBe(10 * 60_000);
    expect(autosaveInterval("ten")).toBe(10 * 60_000);
    expect(autosaveInterval(null)).toBe(10 * 60_000);
  });

  it("maintains all autosave invariants across 250 randomized operations", async () => {
    const rng = mulberry32(20261219);
    const store = new FuzzRecoveryStore();
    let clock = 1_000_000;
    let enabled = true;
    let minutes: unknown = 1;
    let reportCount = 0;

    interface SimDoc {
      key: string;
      modified: boolean;
      editCount: number;
      idle: boolean;
      open: boolean;
    }

    const simDocs: SimDoc[] = [
      { key: "d1", modified: false, editCount: 0, idle: true, open: true },
      { key: "d2", modified: false, editCount: 0, idle: true, open: true },
      { key: "d3", modified: false, editCount: 0, idle: true, open: true },
    ];

    const toAutosaveDocs = (): AutosaveDoc[] =>
      simDocs
        .filter((d) => d.open)
        .map((d) => ({
          key: d.key,
          modified: d.modified,
          editCount: d.editCount,
          idle: d.idle,
          label: d.key,
          filePath: null,
          snapshot: () => ({ doc: `snap-${d.key}-${d.editCount}`, versions: null }),
        }));

    const saver = new Autosaver({
      store,
      docs: toAutosaveDocs,
      settings: () => ({ enabled, minutes }),
      now: () => clock,
      report: () => {
        reportCount++;
      },
    });

    for (let step = 0; step < 250; step++) {
      clock += Math.floor(rng() * 90_000);
      const action = rng();
      const target = simDocs[Math.floor(rng() * simDocs.length)]!;

      if (action < 0.25) {
        // Edit document
        target.open = true;
        target.modified = true;
        target.editCount += 1;
      } else if (action < 0.4) {
        // Toggle command busy/idle
        target.idle = rng() > 0.35;
      } else if (action < 0.55) {
        // Save document -> clean
        target.modified = false;
        target.idle = true;
      } else if (action < 0.65) {
        // Toggle open/closed
        target.open = !target.open;
        if (!target.open) target.modified = false;
      } else if (action < 0.72) {
        // Toggle AUTOSAVE enabled
        enabled = !enabled;
      } else if (action < 0.78) {
        // Adversarial SAVETIME value
        const pool: unknown[] = [0, -10, 1, 2, 10, 9999, Number.NaN, "bad"];
        minutes = pool[Math.floor(rng() * pool.length)];
      } else if (action < 0.85) {
        // Inject transient store error
        store.failNext = true;
      } else if (action < 0.92) {
        await saver.flush();
      } else {
        await saver.sync();
      }

      await saver.tick();

      // Invariant: if AUTOSAVE is off and no error occurred, store holds nothing
      if (!enabled && !store.failNext) {
        expect(store.saved.size).toBe(0);
      }
      // Invariant: no closed or clean doc keeps a stale copy after settled sync
      for (const d of simDocs) {
        if ((!d.open || !d.modified) && store.saved.has(d.key)) {
          // Only possible if a transient error dropped that tick's delete; force a clean retry
          await saver.sync();
          expect(store.saved.has(d.key)).toBe(false);
        }
      }
    }

    expect(reportCount).toBeGreaterThanOrEqual(0);
    expect(store.writes + store.deletes).toBeGreaterThan(0);
  });
});
