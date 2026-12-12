import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDrawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { CommandSession } from "../commands/session";
import { saveCommand } from "../commands/file/fileCommands";
import { allowDiscard } from "../commands/file/closeGuard";
import {
  closeDocument,
  documents,
  newDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../state/documents";
import { useSettingsStore } from "../state/settingsStore";
import { deserialize } from "../io/amdr";
import { t } from "../i18n/t";
import { field, observe, populated } from "../testing/drawingFields";
import openFieldTest from "../io/openCarriesEveryField.test.ts?raw";
import { AUTOSAVE_CHECK_MS } from "./autosave";
import { activeAutosaver, startAutosave } from "./autosaveRuntime";
import { performRecoveryChoice, restoreEntry, type RestoreDeps } from "./restore";
import type { RecoveryCopy, RecoveryEntry, RecoveryStore } from "./recoveryStore";

/**
 * §13.3 end to end: the REAL document store, real drawings and sessions, the
 * real SAVE, the real runtime's timer — and a store that keeps each run's
 * copies the way `src-tauri/src/recovery.rs` does.
 *
 * ⚠⚠ **`FakeDisk` is a MODEL of the Rust store, not the Rust store.** The
 * properties it models — a live run is invisible to `list`, a crash leaves the
 * copies, a clean end deletes them, `discard` only touches what this run
 * adopted — are each measured against the real files in `recovery.rs`'s own
 * tests. What this file proves is that the FRONTEND drives those properties
 * correctly: that a save, a close and a restore make the calls they must.
 */

interface Session {
  alive: boolean;
  adoptedBy: string | null;
  copies: Map<string, RecoveryCopy>;
}

class FakeDisk {
  readonly sessions = new Map<string, Session>();
  /** mtimes of the drafters' own files, as Rust would read them. */
  readonly fileTimes = new Map<string, number>();
  private n = 0;
  run(): FakeRun {
    return new FakeRun(this, `s${++this.n}`);
  }
}

class FakeRun implements RecoveryStore {
  readonly pathsAreFiles = true;
  constructor(
    private readonly disk: FakeDisk,
    readonly id: string,
  ) {
    disk.sessions.set(id, { alive: true, adoptedBy: null, copies: new Map() });
  }
  private get own(): Session {
    return this.disk.sessions.get(this.id)!;
  }
  failReads = false;
  async write(key: string, copy: RecoveryCopy) {
    this.own.copies.set(key, copy);
  }
  async delete(key: string) {
    this.own.copies.delete(key);
  }
  async list(): Promise<RecoveryEntry[]> {
    const out: RecoveryEntry[] = [];
    for (const [sid, s] of this.disk.sessions) {
      if (sid === this.id || s.alive) continue;
      const adopter = s.adoptedBy ? this.disk.sessions.get(s.adoptedBy) : null;
      if (s.adoptedBy && s.adoptedBy !== this.id && adopter?.alive) continue;
      s.adoptedBy = this.id;
      for (const [key, c] of s.copies) {
        const p = c.meta.originalPath;
        out.push({ id: `${sid}/${key}`, meta: c.meta, fileSavedAt: p ? (this.disk.fileTimes.get(p) ?? null) : null });
      }
    }
    return out;
  }
  async read(id: string) {
    if (this.failReads) throw new Error("unreadable");
    const [sid, key] = id.split("/");
    const c = this.disk.sessions.get(sid!)!.copies.get(key!)!;
    return { doc: c.doc, versions: c.versions };
  }
  async discard(id: string) {
    const [sid, key] = id.split("/");
    const s = this.disk.sessions.get(sid!)!;
    if (s.adoptedBy !== this.id) throw new Error("belongs to a running Draft");
    s.copies.delete(key!);
  }
  /** A crash: nothing cleaned up, the lock released. */
  crash() {
    this.own.alive = false;
  }
  /** A clean exit: this run's copies deleted. */
  end() {
    this.own.alive = false;
    this.own.copies.clear();
  }
  copies(): Map<string, RecoveryCopy> {
    return this.own.copies;
  }
}

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
  clear = (): void => this.map.clear();
  key = (i: number): string | null => [...this.map.keys()][i] ?? null;
  get length(): number {
    return this.map.size;
  }
}

/**
 * ⛔ **OPEN's own list of what a drawing carries**, read out of
 * `openCarriesEveryField.test.ts` rather than copied — a second list here would
 * be the drift that file exists to end. A field added there is checked here too.
 */
const CARRIED: readonly string[] = (() => {
  const m = /const CARRIED = \[([\s\S]*?)\] as const;/.exec(openFieldTest);
  if (!m) return [];
  const body = m[1]!.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...body.matchAll(/"([A-Za-z]+)"/g)].map((x) => x[1]!);
})();

const echoed: string[] = [];
const build = (scaffolding = false): DraftDocument => {
  const drawing = createDrawing(undefined, scaffolding);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoed.push(text),
  });
  return { drawing, session };
};

const TEN_MIN = 10 * 60_000;
let stop: (() => void) | null = null;

/** Launch a run: its store and its autosave, as `App` starts them. */
function launch(disk: FakeDisk): FakeRun {
  stop?.();
  const run = disk.run();
  stop = startAutosave(run);
  return run;
}

/** Past the interval and one check, so the timer has fired and settled. */
const waitOutTheInterval = () => vi.advanceTimersByTimeAsync(TEN_MIN + AUTOSAVE_CHECK_MS);

function deps(run: FakeRun, over: Partial<RestoreDeps> = {}): RestoreDeps {
  return {
    store: run,
    mint: newDocument,
    isOpen: async (path, exceptId) =>
      documents().some((d) => d.drawing.id !== exceptId && d.drawing.filePath === path),
    secure: async (key) => (await activeAutosaver()?.writeNow(key)) ?? false,
    close: (id) => {
      allowDiscard(id);
      closeDocument(id);
    },
    say: (key, params) => echoed.push(t(key, params)),
    ...over,
  };
}

function drawSomething(doc: DraftDocument) {
  doc.drawing.add(makeLine(`e${doc.drawing.editCount}`, pt(0, 0), pt(10, 5), "0"));
}

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetDocuments();
  serveDocuments(build);
  echoed.length = 0;
  useSettingsStore.getState().setDrafting({ autosave: true, autosaveMinutes: 10 });
});

afterEach(() => {
  stop?.();
  stop = null;
  resetDocuments();
  vi.useRealTimers();
});

describe("§13.3 lifecycle — a copy exists exactly while work is unsaved", () => {
  it("a dirty drawing gets a copy after the interval — and a clean one never does", async () => {
    const run = launch(new FakeDisk());
    const dirty = newDocument()!;
    newDocument(); // clean, untouched
    drawSomething(dirty);
    await waitOutTheInterval();
    expect([...run.copies().keys()]).toEqual([dirty.drawing.id]);
  });

  it("a REAL drawing's later change is copied again; an idle one is not rewritten", async () => {
    const run = launch(new FakeDisk());
    const doc = newDocument()!;
    drawSomething(doc);
    await waitOutTheInterval();
    const first = run.copies().get(doc.drawing.id)!;
    await waitOutTheInterval();
    expect(run.copies().get(doc.drawing.id), "an unchanged drawing was rewritten").toBe(first);
    drawSomething(doc);
    await waitOutTheInterval();
    const second = run.copies().get(doc.drawing.id)!;
    expect(second, "a changed drawing was never copied again").not.toBe(first);
    expect(JSON.parse(second.doc).entities).toHaveLength(2);
  });

  it("⛔ SAVE deletes the copy — through the real SAVE command", async () => {
    const run = launch(new FakeDisk());
    const doc = newDocument()!;
    doc.drawing.filePath = "/work/clinic.amdr";
    drawSomething(doc);
    await waitOutTheInterval();
    expect(run.copies().size).toBe(1);
    await doc.session.run(saveCommand);
    expect(doc.drawing.modified, "the save itself failed").toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(run.copies().size, "a saved drawing kept its recovery copy").toBe(0);
  });

  it("⛔ a clean CLOSE deletes the copy — the drafter chose to discard", async () => {
    const run = launch(new FakeDisk());
    const doc = newDocument()!;
    drawSomething(doc);
    await waitOutTheInterval();
    allowDiscard(doc.drawing.id);
    expect(closeDocument(doc.drawing.id)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(run.copies().size).toBe(0);
  });

  it("⛔ a CRASH leaves the copy, and the next launch offers it", async () => {
    const disk = new FakeDisk();
    const a = launch(disk);
    const doc = newDocument()!;
    doc.drawing.filePath = "/work/clinic.amdr";
    drawSomething(doc);
    await waitOutTheInterval();
    a.crash();

    const b = launch(disk);
    const offered = await b.list();
    expect(offered).toHaveLength(1);
    expect(offered[0]!.meta.originalPath).toBe("/work/clinic.amdr");
    expect(offered[0]!.meta.label).toBe("clinic");
  });

  it("⛔ a CLEAN exit offers nothing at the next launch", async () => {
    const disk = new FakeDisk();
    const a = launch(disk);
    drawSomething(newDocument()!);
    await waitOutTheInterval();
    a.end();
    expect(await launch(disk).list()).toEqual([]);
  });

  it("⛔ two instances: neither is offered the other's copies, and a close in one leaves the other's alone", async () => {
    const disk = new FakeDisk();
    const a = launch(disk);
    const docA = newDocument()!;
    drawSomething(docA);
    await waitOutTheInterval();
    stop?.();
    stop = null;
    resetDocuments();
    serveDocuments(build);

    const b = launch(disk);
    const docB = newDocument()!;
    drawSomething(docB);
    await waitOutTheInterval();
    expect(await b.list(), "B was offered A's live copy").toEqual([]);
    allowDiscard(docB.drawing.id);
    closeDocument(docB.drawing.id);
    await vi.advanceTimersByTimeAsync(0);
    expect(a.copies().size, "B's close touched A's copy").toBe(1);

    // A crashes; B has adopted nothing yet, so a third instance is offered it once.
    a.crash();
    const c = launch(disk);
    expect(await c.list()).toHaveLength(1);
    expect(await b.list(), "two live instances were offered the same copy").toEqual([]);
  });

  it("the switch OFF removes this run's copies at once", async () => {
    const run = launch(new FakeDisk());
    drawSomething(newDocument()!);
    await waitOutTheInterval();
    expect(run.copies().size).toBe(1);
    useSettingsStore.getState().setDrafting({ autosave: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.copies().size).toBe(0);
  });
});

/** Crash with `populated()` open, then launch again and list. */
async function crashWithEverything(opts: { path?: string | null } = {}) {
  const disk = new FakeDisk();
  const a = launch(disk);
  const doc = newDocument()!;
  doc.drawing.adoptFrom(populated());
  doc.drawing.filePath = opts.path === undefined ? "/work/clinic.amdr" : opts.path;
  drawSomething(doc);
  // One §18 step, as a command's commit would record it.
  const line = makeLine("v1", pt(1, 1), pt(4, 4), "0");
  doc.session.versions.append({ label: "Line", time: 5, author: "k7", before: [], after: [line] });
  const steps = doc.session.versions.length;
  await waitOutTheInterval();
  const copy = [...a.copies().values()][0]!;
  a.crash();
  stop?.();
  stop = null;
  resetDocuments();
  serveDocuments(build);
  const b = launch(disk);
  const [entry] = await b.list();
  return { disk, b, entry: entry!, copy, steps };
}

describe("§13.3 restore — the drawing IS the copy", () => {
  it("⚠ OPEN's list was read — an empty one would pass everything below", () => {
    expect(CARRIED.length, "the CARRIED list moved or was reworded").toBeGreaterThan(30);
    expect(CARRIED).toContain("imageDefsById");
    expect(CARRIED).toContain("annoAllVisibleValue");
  });

  it("⛔⛔ every CARRIED field of the restored drawing equals the copy's, field by field", async () => {
    const { b, entry, copy } = await crashWithEverything();
    const doc = await restoreEntry(entry, deps(b));
    expect(doc).not.toBeNull();
    const fromCopy = deserialize(JSON.parse(copy.doc), doc!.drawing.id).drawing;
    const dropped = CARRIED.filter(
      (k) => JSON.stringify(observe(field(doc!.drawing, k))) !== JSON.stringify(observe(field(fromCopy, k))),
    );
    expect(dropped, "RESTORE read these from the copy and did not hand them over").toEqual([]);
    // ⚠ And the copy is not two absences agreeing: it holds the populated drawing.
    const fresh = createDrawing();
    const empty = CARRIED.filter(
      (k) => k !== "name" && JSON.stringify(observe(field(fromCopy, k))) === JSON.stringify(observe(field(fresh, k))),
    );
    expect(empty, "the recovery copy lost these on the way to disk").toEqual([]);
  });

  it("⛔ it keeps its original path, so SAVE goes to the right file — and it is DIRTY", async () => {
    const { b, entry } = await crashWithEverything();
    const doc = (await restoreEntry(entry, deps(b)))!;
    expect(doc.drawing.filePath).toBe("/work/clinic.amdr");
    expect(doc.drawing.modified, "a restored drawing read as saved").toBe(true);
    expect(documents().map((d) => d.drawing.id)).toContain(doc.drawing.id);
  });

  it("§18's version log comes back with it", async () => {
    const { b, entry, steps } = await crashWithEverything();
    expect(steps).toBeGreaterThan(0);
    const doc = (await restoreEntry(entry, deps(b)))!;
    expect(doc.session.versions.length).toBe(steps);
  });

  it("⛔⛔ this run's copy is written BEFORE the old one is discarded", async () => {
    const { b, entry } = await crashWithEverything();
    const order: string[] = [];
    const doc = (await restoreEntry(
      entry,
      deps(b, {
        secure: async (key) => {
          order.push("secure");
          return (await activeAutosaver()!.writeNow(key));
        },
        store: {
          pathsAreFiles: true,
          write: (k, c) => b.write(k, c),
          delete: (k) => b.delete(k),
          list: () => b.list(),
          read: (id) => b.read(id),
          discard: async (id) => {
            order.push("discard");
            await b.discard(id);
          },
        },
      }),
    ))!;
    expect(order).toEqual(["secure", "discard"]);
    expect(b.copies().has(doc.drawing.id), "the restored drawing has no copy of its own").toBe(true);
    expect(await b.list(), "the restored copy is still being offered").toEqual([]);
  });

  it("if this run cannot hold a copy, the OLD one is kept — two copies, never none", async () => {
    const { b, entry, disk } = await crashWithEverything();
    await restoreEntry(entry, deps(b, { secure: async () => false }));
    const [sid, key] = entry.id.split("/");
    expect(disk.sessions.get(sid!)!.copies.has(key!)).toBe(true);
  });

  it("a copy that cannot be read restores nothing, leaves no tab, and is kept", async () => {
    const { b, entry, disk } = await crashWithEverything();
    b.failReads = true;
    expect(await restoreEntry(entry, deps(b))).toBeNull();
    expect(documents()).toHaveLength(0);
    const [sid, key] = entry.id.split("/");
    expect(disk.sessions.get(sid!)!.copies.has(key!)).toBe(true);
  });
});

describe("§13.3 restore — never silently overwrite", () => {
  it("⛔⛔ a file NEWER than the copy is not the restored drawing's save target", async () => {
    const { b, entry } = await crashWithEverything();
    const newer = { ...entry, fileSavedAt: entry.meta.autosavedAt + 1 };
    const doc = (await restoreEntry(newer, deps(b)))!;
    expect(doc.drawing.filePath, "Ctrl+S would replace newer work with older").toBeNull();
    expect(doc.drawing.displayName).toBe("clinic");
    expect(echoed.join("\n")).toContain("/work/clinic.amdr");
  });

  it("an OLDER file is — that is the ordinary crash", async () => {
    const { b, entry } = await crashWithEverything();
    const older = { ...entry, fileSavedAt: entry.meta.autosavedAt - 1 };
    expect((await restoreEntry(older, deps(b)))!.drawing.filePath).toBe("/work/clinic.amdr");
  });

  it("⛔ a path another tab already holds is not taken — one path, one tab", async () => {
    const { b, entry } = await crashWithEverything();
    const other = newDocument()!;
    other.drawing.filePath = "/work/clinic.amdr";
    const doc = (await restoreEntry(entry, deps(b)))!;
    expect(doc.drawing.filePath).toBeNull();
  });

  it("a never-saved drawing is restored never-saved", async () => {
    const { b, entry } = await crashWithEverything({ path: null });
    const doc = (await restoreEntry(entry, deps(b)))!;
    expect(doc.drawing.filePath).toBeNull();
    expect(doc.drawing.modified).toBe(true);
  });
});

describe("§13.3 the three answers", () => {
  it("DISCARD drops the copy and opens nothing", async () => {
    const { b, entry, disk } = await crashWithEverything();
    expect(await performRecoveryChoice("discard", entry, deps(b))).toBe("discarded");
    expect(documents()).toHaveLength(0);
    b.end();
    expect(await launch(disk).list(), "a discarded copy was offered again").toEqual([]);
  });

  it("LATER touches nothing — the copy is offered at the next launch", async () => {
    const { b, entry, disk } = await crashWithEverything();
    expect(await performRecoveryChoice("later", entry, deps(b))).toBe("kept");
    expect(documents()).toHaveLength(0);
    b.end();
    expect(await launch(disk).list()).toHaveLength(1);
  });

  it("⛔ an answer NEVER rejects, even when the store throws — the dialog's `void-safe` rests on this", async () => {
    const { b, entry } = await crashWithEverything();
    const throwing: RecoveryStore = {
      pathsAreFiles: true,
      write: (k, c) => b.write(k, c),
      delete: (k) => b.delete(k),
      list: () => b.list(),
      read: async () => {
        throw new Error("read failed");
      },
      discard: async () => {
        throw new Error("discard failed");
      },
    };
    await expect(performRecoveryChoice("restore", entry, deps(b, { store: throwing }))).resolves.toBe("failed");
    await expect(performRecoveryChoice("discard", entry, deps(b, { store: throwing }))).resolves.toBe("failed");
    const boom = deps(b, {
      mint: () => {
        throw new Error("no window");
      },
    });
    await expect(performRecoveryChoice("restore", entry, boom)).resolves.toBe("failed");
  });

  it("RESTORE opens it", async () => {
    const { b, entry } = await crashWithEverything();
    expect(await performRecoveryChoice("restore", entry, deps(b))).toBe("restored");
    expect(documents()).toHaveLength(1);
  });
});
