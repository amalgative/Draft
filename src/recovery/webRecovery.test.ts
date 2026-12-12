import { beforeEach, describe, expect, it, vi } from "vitest";
import { Autosaver } from "./autosave";
import { asAutosaveDoc } from "./autosaveRuntime";
import { browserRecoveryStore, pendingRecoveries } from "./browserRecoveryStore";
import {
  performRecoveryChoice,
  recoveryFacts,
  restoreEntry,
  restoreInto,
  type RestoreDeps,
} from "./restore";
import type { RecoveryEntry, RecoveryStore } from "./recoveryStore";
import type { RecoveryRecord, RecoveryRecords } from "../ipc/indexedDbRecovery";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { AddEntitiesCommand } from "../engine/commands/entityCommands";
import {
  closeDocument,
  documents,
  newDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../state/documents";
import { amdrRead } from "../ipc/commands";
import { resetWritten } from "../ipc/browserFiles";
import { allowDiscard } from "../commands/file/closeGuard";
import { t } from "../i18n/t";
import {
  adoptSession,
  holdSessionLock,
  liveSessions,
  newSessionId,
  type LocksLike,
} from "../ipc/sessionLocks";

/**
 * ## Recovery copies — the Restore / Discard / Later offer, the web half (W2)
 *
 * ⚠⚠ **W2's recovery test (it lived at commands/file/recovery.test.ts), every case kept, adapted when
 * the desktop's and the browser's recovery became ONE design (2026-09-23).**
 * W2's `Autosaver.tick(docs)` is the one scheduler's `flush()` (its timer was
 * the interval, so its tick copied whatever had changed — which is what the
 * hidden-tab trigger still does); `track(docs)` is `observe()`; its
 * `restoreAsNewDocument` / `performRecoveryChoice` / `recoveryOfferText` are
 * `restoreEntry` / `performRecoveryChoice` / `recoveryFacts`, reached through
 * the browser's `RecoveryStore` over W2's record table.
 *
 * ⚠ **Through the record table's interface**, with a table that keeps rows in a
 * map — the repo has no `fake-indexeddb`, and adding one is a dependency
 * decision. The IndexedDB table itself is `indexedDbRecovery.test.ts`. This map
 * is a TEST DOUBLE, not a fallback anything ships with.
 */
class MapStore implements RecoveryRecords {
  readonly rows = new Map<string, RecoveryRecord>();
  writes = 0;
  async write(r: RecoveryRecord) {
    this.writes++;
    this.rows.set(r.id, structuredClone(r));
  }
  async list() {
    return [...this.rows.values()];
  }
  async read(id: string) {
    return this.rows.get(id) ?? null;
  }
  async delete(id: string) {
    this.rows.delete(id);
  }
}

function doc(name = "Plan"): DraftDocument {
  const drawing = new Drawing(`id-${name}`, name);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}
const draw = (d: Drawing, id = `L${Math.random()}`) =>
  historyFor(d).execute(new AddEntitiesCommand(d, [makeLine(id, pt(0, 0), pt(10, 0), "0")]));

let clock = 1_000;
const now = () => clock;

/** The browser store over a table, for one visit, with `live` visits held open elsewhere. */
function browser(
  records: RecoveryRecords,
  session: string,
  opts: { live?: string[]; adopt?: (s: string) => boolean } = {},
): RecoveryStore {
  return browserRecoveryStore({
    records,
    session,
    liveSessions: async () => new Set(opts.live ?? []),
    adopt: async (s) => (opts.adopt ? opts.adopt(s) : true),
  });
}

/** The one scheduler, following exactly `docs` — W2's `Autosaver(store, visit, now)`. */
function saverFor(records: RecoveryRecords, session: string, docs: () => readonly DraftDocument[]) {
  return new Autosaver({
    store: browser(records, session),
    docs: () => docs().map(asAutosaveDoc),
    settings: () => ({ enabled: true, minutes: 10 }),
    now,
  });
}

beforeEach(() => {
  clock = 1_000;
  resetDocuments();
  resetWritten();
});

describe("⛔ the autosaver copies dirty drawings, and only those", () => {
  it("a clean drawing is not copied; a dirty one is, with what a save would write", async () => {
    const store = new MapStore();
    const a = doc("Clean");
    const b = doc("Dirty");
    draw(b.drawing, "x1");
    const saver = saverFor(store, "visit-1", () => [a, b]);
    expect(await saver.flush()).toBe(1);
    const [row] = [...store.rows.values()];
    expect(row!.id).toBe(`visit-1:${b.drawing.id}`);
    expect(row!.session).toBe("visit-1");
    expect(JSON.parse(row!.doc).entities.map((e: { id: string }) => e.id)).toEqual(["x1"]);
  });

  it("⚠ an UNCHANGED dirty drawing is not re-serialised every tick", async () => {
    const store = new MapStore();
    const a = doc();
    draw(a.drawing);
    const saver = saverFor(store, "v", () => [a]);
    await saver.flush();
    await saver.flush();
    expect(store.writes, "the same state was copied twice").toBe(1);
    draw(a.drawing);
    await saver.flush();
    expect(store.writes, "a change after the copy was not copied").toBe(2);
  });

  it("⛔ a drawing that becomes CLEAN has its copy deleted — it was saved", async () => {
    // A copy older than the file, offered next visit, would read as NEWER work.
    const store = new MapStore();
    const a = doc();
    draw(a.drawing);
    const saver = saverFor(store, "v", () => [a]);
    await saver.flush();
    a.drawing.markSaved();
    await saver.flush();
    expect(store.rows.size).toBe(0);
  });

  it("⚠ a CLOSED drawing's copy is deleted — the close guard already asked", async () => {
    const store = new MapStore();
    const a = doc("A");
    const b = doc("B");
    draw(a.drawing);
    draw(b.drawing);
    let open = [a, b];
    const saver = saverFor(store, "v", () => open);
    await saver.flush();
    open = [b];
    await saver.flush();
    expect([...store.rows.keys()]).toEqual([`v:${b.drawing.id}`]);
  });

  it("⚠ records WHEN it was copied and when it was last saved or opened", async () => {
    const store = new MapStore();
    const a = doc();
    a.drawing.filePath = "mem:1/Plan.amdr";
    const saver = saverFor(store, "v", () => [a]);
    clock = 5_000;
    saver.observe(); // opened, clean, with a file: last saved = now
    clock = 9_000;
    draw(a.drawing);
    await saver.flush();
    const row = [...store.rows.values()][0]!;
    expect(row.autosavedAt).toBe(9_000);
    expect(row.lastSavedAt).toBe(5_000);
  });

  it("⚠ a never-saved Drawing1 says NEVER, not the time the tab opened", async () => {
    const store = new MapStore();
    const a = doc();
    const saver = saverFor(store, "v", () => [a]);
    saver.observe();
    draw(a.drawing);
    await saver.flush();
    expect([...store.rows.values()][0]!.lastSavedAt).toBeNull();
  });
});

describe("⛔⛔ what is OFFERED — never another open tab's live work", () => {
  const row = (id: string, session: string, at: number): RecoveryRecord => ({
    id,
    session,
    origin: "autosave",
    name: id,
    filePath: null,
    autosavedAt: at,
    lastSavedAt: null,
    doc: "{}",
    versions: null,
  });

  it("⛔ a copy whose session is still open is NOT offered", async () => {
    const store = new MapStore();
    await store.write(row("dead", "gone", 1));
    await store.write(row("live", "open-tab", 2));
    const offered = await pendingRecoveries(store, (s) => s === "open-tab");
    expect(offered.map((r) => r.id)).toEqual(["dead"]);
    // …and the browser store asks exactly that question.
    const listed = await browser(store, "me", { live: ["open-tab"] }).list();
    expect(listed.map((e) => e.id)).toEqual(["dead"]);
  });

  it("newest first", async () => {
    const store = new MapStore();
    await store.write(row("old", "a", 1));
    await store.write(row("new", "b", 9));
    expect((await pendingRecoveries(store, () => false)).map((r) => r.id)).toEqual(["new", "old"]);
  });

  it("⛔ this visit's OWN copies are never offered to it", async () => {
    const store = new MapStore();
    await store.write(row("mine", "me", 1));
    expect(await browser(store, "me").list()).toEqual([]);
  });

  it("⛔ a visit another tab ADOPTED is not offered twice, and cannot be discarded here", async () => {
    // Rule 4 of the one contract, which W2's store did not keep: two tabs opened
    // after a crash were both offered the same copy.
    const store = new MapStore();
    await store.write(row("dead", "gone", 1));
    const first = browser(store, "tab-1");
    expect((await first.list()).map((e) => e.id)).toEqual(["dead"]);
    const second = browser(store, "tab-2", { adopt: () => false });
    expect(await second.list(), "two tabs were offered one copy").toEqual([]);
    await expect(second.discard("dead")).rejects.toThrow(/still open/);
    expect(store.rows.has("dead")).toBe(true);
    await first.discard("dead");
    expect(store.rows.has("dead")).toBe(false);
  });

  /**
   * ⚠⚠ **One browser's Web Locks, shared by every tab** — and the store over
   * the REAL `liveSessions` / `adoptSession` / `holdSessionLock`, as
   * `platform.ts` wires it. The `browser()` double above answers "live" from a
   * fixed list, so an adoption never made a visit look live to the page that
   * adopted it — which is exactly how a second `list` came to hide everything
   * the first one adopted (2026-09-23: under `React.StrictMode`, whose double
   * mount effect throws the FIRST list's answer away, the dev server never
   * offered a copy at all).
   *
   * ⚠ A name is held by one page at a time, and a page asking again for a name
   * it already holds is refused too — Web Locks are not re-entrant.
   */
  function sharedLocks(): LocksLike {
    const held = new Set<string>();
    return {
      request(name: string, a: unknown, b?: unknown): Promise<unknown> {
        const cb = (typeof a === "function" ? a : b) as (lock: unknown) => Promise<unknown>;
        if (held.has(name)) return cb(null);
        held.add(name);
        return cb({ name });
      },
      async query() {
        return { held: [...held].map((name) => ({ name })) };
      },
    } as LocksLike;
  }
  function tab(records: RecoveryRecords, api: LocksLike): RecoveryStore {
    const session = newSessionId();
    holdSessionLock(session);
    return browserRecoveryStore({ records, session, liveSessions, adopt: (s) => adoptSession(s, api) });
  }

  it("⛔⛔ listing TWICE offers the same copies — a visit THIS page adopted is not live work", async () => {
    const api = sharedLocks();
    vi.stubGlobal("navigator", { locks: api });
    try {
      const store = new MapStore();
      await store.write(row("dead", "gone", 1));
      await store.write(row("live", "open-tab", 2));
      // The other tab's lock, held for its life — never settled, so not awaited.
      void api.request("amalgative-draft-session:open-tab", () => new Promise<never>(() => {}));
      const page = tab(store, api);
      expect((await page.list()).map((e) => e.id)).toEqual(["dead"]);
      expect(
        (await page.list()).map((e) => e.id),
        "the second list hid what the first adopted — StrictMode's dev server offers nothing",
      ).toEqual(["dead"]);
      // ⚠⚠ …and two lists IN FLIGHT at once — which is what StrictMode really
      // does: mount, unmount and mount run before either list settles, so the
      // second asked for the lock the first was still taking, was refused by
      // its own page, and answered nothing.
      const reloaded = tab(store, api);
      await store.write(row("dead-2", "gone-2", 3));
      const both = await Promise.all([reloaded.list(), reloaded.list()]);
      expect(
        both.map((l) => l.map((e) => e.id)),
        "two concurrent lists on one page disagreed — the one StrictMode keeps said nothing",
      ).toEqual([["dead-2"], ["dead-2"]]);
      // …and the rules the fix must not loosen: another tab is still refused,
      // an open tab's work is still never offered, and Discard still works here.
      expect(await tab(store, api).list(), "two tabs were offered one copy").toEqual([]);
      await page.discard("dead");
      expect(store.rows.has("dead")).toBe(false);
      await expect(page.discard("live")).rejects.toThrow(/still open/);
      expect(store.rows.has("live")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("⛔ the retired slot is moved in ONCE, before the first offer, and offered as what it is", async () => {
    const store = new MapStore();
    let moves = 0;
    const page = browserRecoveryStore({
      records: store,
      session: "me",
      liveSessions: async () => new Set(),
      adopt: async () => true,
      migrate: async (records) => {
        moves++;
        await records.write({ ...row("legacy-slot:dev-preview.amdr", "legacy-slot", 5), origin: "legacySlot" });
      },
    });
    const listed = await page.list();
    await page.list();
    expect(moves, "the slot was migrated more than once in a visit").toBe(1);
    expect(listed.map((e) => e.meta.origin)).toEqual(["legacySlot"]);
  });
});

describe("⛔⛔ Restore / Discard / Later", () => {
  /** A copy left by visit "gone", as the browser store offers it. */
  async function copyOf(
    name: string,
    lines: number,
  ): Promise<{ store: MapStore; page: RecoveryStore; entry: RecoveryEntry; record: RecoveryRecord }> {
    const store = new MapStore();
    const a = doc(name);
    for (let i = 0; i < lines; i++) draw(a.drawing, `r${i}`);
    a.drawing.filePath = "mem:dead/Plan.amdr";
    await saverFor(store, "gone", () => [a]).flush();
    const page = browser(store, "now");
    const [entry] = await page.list();
    return { store, page, entry: entry!, record: [...store.rows.values()][0]! };
  }

  const said: string[] = [];
  function deps(page: RecoveryStore, over: Partial<RestoreDeps> = {}): RestoreDeps {
    return {
      store: page,
      mint: newDocument,
      isOpen: async () => false,
      secure: async () => true,
      close: (id) => {
        allowDiscard(id);
        closeDocument(id);
      },
      say: (key, params) => said.push(t(key, params)),
      ...over,
    };
  }

  it("⛔⛔ RESTORE opens a DIRTY drawing that owns NO file — nothing is overwritten silently", async () => {
    const { record } = await copyOf("Plan", 2);
    const target = doc("Drawing2");
    // ⚠ A target that ALREADY names a file — found by mutation: with a fresh
    // tab's null path, deleting the line that clears it changed nothing.
    target.drawing.filePath = "mem:live/Other.amdr";
    restoreInto(
      { drawing: target.drawing, versions: target.session.versions, history: historyFor(target.drawing) },
      record,
    );
    expect(target.drawing.totalCount).toBe(2);
    expect(target.drawing.modified, "a restored drawing reads as saved — its SAVE would be skipped").toBe(true);
    expect(target.drawing.filePath, "a restore took ownership of a file").toBeNull();
  });

  it("⛔⛔ …and through the browser store, a copy that HAD a path is restored without one", async () => {
    const off = serveDocuments(() => doc(`D${documents().length + 1}`));
    try {
      const { page, entry } = await copyOf("Plan", 1);
      expect(entry.meta.originalPath).toBe("mem:dead/Plan.amdr");
      const restored = await restoreEntry(entry, deps(page));
      expect(restored!.drawing.filePath, "a browser path is a dead token, never a save target").toBeNull();
      expect(restored!.drawing.modified).toBe(true);
    } finally {
      off();
    }
  });

  it("⛔⛔ RESTORE deletes the old copy only AFTER this visit's copy is taken", async () => {
    // Deleted first, a crash between would leave the work in memory ALONE.
    const off = serveDocuments(() => doc(`D${documents().length + 1}`));
    try {
      const { store, entry, record } = await copyOf("Plan", 1);
      const seen: string[] = [];
      const watched: RecoveryRecords = {
        write: (r) => store.write(r),
        list: () => store.list(),
        read: (id) => store.read(id),
        delete: async (id) => {
          seen.push(`delete ${id}`);
          await store.delete(id);
        },
      };
      const page = browser(watched, "now");
      await page.list();
      const outcome = await performRecoveryChoice("restore", entry, {
        ...deps(page),
        mint: () => {
          seen.push("restore");
          return newDocument();
        },
        secure: async () => {
          seen.push("persist");
          return true;
        },
      });
      expect(outcome).toBe("restored");
      expect(seen).toEqual(["restore", "persist", `delete ${record.id}`]);
    } finally {
      off();
    }
  });

  it("⚠ a restore that FAILS keeps the copy", async () => {
    const { store, page, entry, record } = await copyOf("Plan", 1);
    const outcome = await performRecoveryChoice("restore", entry, deps(page, { mint: () => null }));
    expect(outcome).toBe("failed");
    expect(store.rows.has(record.id)).toBe(true);
  });

  it("DISCARD deletes; LATER keeps", async () => {
    const { store, page, entry, record } = await copyOf("Plan", 1);
    expect(await performRecoveryChoice("later", entry, deps(page))).toBe("kept");
    expect(store.rows.has(record.id)).toBe(true);
    expect(await performRecoveryChoice("discard", entry, deps(page))).toBe("discarded");
    expect(store.rows.has(record.id)).toBe(false);
  });

  it("⚠ restoring opens a TAB, and a copy that will not load leaves no empty one", async () => {
    const off = serveDocuments(() => doc(`D${documents().length + 1}`));
    try {
      const good = await copyOf("Plan", 3);
      said.length = 0;
      expect(await restoreEntry(good.entry, deps(good.page))).not.toBeNull();
      expect(documents()).toHaveLength(1);
      expect(documents()[0]!.drawing.totalCount).toBe(3);

      const bad = await copyOf("Plan", 1);
      const row = [...bad.store.rows.values()][0]!;
      bad.store.rows.set(row.id, { ...row, doc: "{not json" });
      expect(await restoreEntry(bad.entry, deps(bad.page))).toBeNull();
      expect(documents(), "a failed restore left its tab behind").toHaveLength(1);
      expect(said.join(" ")).toMatch(/Could not restore "Plan"/);
      expect(bad.store.rows.has(row.id), "the copy of a failed restore was lost").toBe(true);
    } finally {
      off();
    }
  });

  it("⚠⚠ a recovery copy is NEVER a file — OPEN cannot find one", async () => {
    // web-build-traps §4: with a second store, a reopen could be satisfied by
    // the copy. Nothing reads the recovery store as a path.
    const { entry } = await copyOf("Plan", 1);
    expect(await amdrRead(entry.id)).toBeNull();
    expect(await amdrRead("mem:dead/Plan.amdr").catch(() => null)).toBeNull();
  });

  it("the words: which drawing, when copied, when saved — and the old slot says what it was", async () => {
    const off = serveDocuments(() => doc(`D${documents().length + 1}`));
    try {
      const { page, entry } = await copyOf("Plan", 1);
      const facts = recoveryFacts({ ...entry, fileSavedAt: null }, page.pathsAreFiles);
      expect(facts.name).toBe("Plan");
      expect(facts.autosaved).toMatch(/Recovery copy taken:/);
      expect(facts.saved).toBe("Never saved as a file.");
      expect(facts.where, "a browser path is not shown as a file").toBeNull();
      const slot = recoveryFacts({ ...entry, meta: { ...entry.meta, origin: "legacySlot" } }, false);
      expect(slot.note).toMatch(/earlier version of Draft/);
      said.length = 0;
      expect(await performRecoveryChoice("later", entry, deps(page))).toBe("kept");
      expect(said, "LATER said something").toEqual([]);
      await performRecoveryChoice("restore", entry, deps(page));
      expect(said.join(" ")).toMatch(/SAVE keeps it as a file/);
    } finally {
      off();
    }
  });
});

describe("the fixture is what it claims", () => {
  it("⚠ createDrawing is clean, and drawing on it makes it dirty", () => {
    const d = createDrawing();
    expect(d.modified).toBe(false);
    draw(d);
    expect(d.modified).toBe(true);
  });
});
