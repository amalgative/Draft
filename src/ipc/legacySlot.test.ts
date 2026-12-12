import { describe, expect, it } from "vitest";
import { migrateLegacySlot } from "./legacySlot";
import {
  LEGACY_DRAWING_PREFIX,
  LEGACY_SLOT_PATH,
  LEGACY_VERSIONS_PREFIX,
  LS_RECENT,
} from "./commands";
import type { RecoveryRecord, RecoveryRecords } from "./indexedDbRecovery";
import { restoreInto } from "../recovery/restore";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { serialize } from "../io/amdr";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";

/**
 * ## The retired slot — a drawing already there must not be lost (W2)
 *
 * The web build's SAVE kept one drawing in localStorage until W2. The first W2
 * load moves it into the recovery store and clears the slot — in that order.
 */

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
  clear = () => this.map.clear();
  key = (i: number) => [...this.map.keys()][i] ?? null;
  get length() {
    return this.map.size;
  }
}

class MapStore implements RecoveryRecords {
  readonly rows = new Map<string, RecoveryRecord>();
  fail = false;
  async write(r: RecoveryRecord) {
    if (this.fail) throw new Error("QuotaExceededError");
    this.rows.set(r.id, r);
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

function slotWithDrawing(): { storage: MemoryStorage; json: string } {
  const d = new Drawing("d", "Site plan");
  d.add(makeLine("keep-me", pt(0, 0), pt(5, 5), "0"));
  const json = JSON.stringify(serialize(d));
  const storage = new MemoryStorage();
  storage.setItem(`${LEGACY_DRAWING_PREFIX}${LEGACY_SLOT_PATH}`, json);
  storage.setItem(
    `${LEGACY_VERSIONS_PREFIX}${LEGACY_SLOT_PATH}`,
    JSON.stringify({ deltas: [{ seq: 1, label: "Line", time: 1, author: "", data: { before: [], after: [] } }], marks: [] }),
  );
  storage.setItem(LS_RECENT, JSON.stringify([LEGACY_SLOT_PATH, "mem:x/other.amdr"]));
  storage.setItem("amalgative-draft-settings", "{}");
  return { storage, json };
}

describe("⛔⛔ the slot's drawing moves into recovery, then the slot is cleared", () => {
  it("⛔ the drawing, its name and its log arrive as a recovery copy worded as the old slot", async () => {
    const { storage, json } = slotWithDrawing();
    const store = new MapStore();
    expect(await migrateLegacySlot(store, 42, storage)).toBe(1);
    const [row] = [...store.rows.values()];
    expect(row).toMatchObject({ origin: "legacySlot", name: "Site plan", filePath: null, doc: json });
    expect(JSON.parse(row!.versions!).deltas).toHaveLength(1);
  });

  it("⛔ and it RESTORES — the drawing, not just a record of one", async () => {
    const { storage } = slotWithDrawing();
    const store = new MapStore();
    await migrateLegacySlot(store, 42, storage);
    const target = new Drawing("t", "Drawing3");
    const session = new CommandSession(target, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    restoreInto({ drawing: target, versions: session.versions, history: historyFor(target) }, [...store.rows.values()][0]!);
    expect(target.get("keep-me")).toBeDefined();
    expect(target.modified).toBe(true);
    expect(session.versions.length).toBe(1);
  });

  it("⛔ the slot's keys are gone, and so is its name from the recent list — nothing else is touched", async () => {
    const { storage } = slotWithDrawing();
    await migrateLegacySlot(new MapStore(), 42, storage);
    expect(storage.getItem(`${LEGACY_DRAWING_PREFIX}${LEGACY_SLOT_PATH}`)).toBeNull();
    expect(storage.getItem(`${LEGACY_VERSIONS_PREFIX}${LEGACY_SLOT_PATH}`)).toBeNull();
    expect(JSON.parse(storage.getItem(LS_RECENT)!)).toEqual(["mem:x/other.amdr"]);
    expect(storage.getItem("amalgative-draft-settings")).toBe("{}");
  });

  it("⛔⛔ a copy that could NOT be kept leaves the slot exactly as it was", async () => {
    // Cleared first, a failed write would be the drafter's only copy, deleted.
    const { storage, json } = slotWithDrawing();
    const store = new MapStore();
    store.fail = true;
    await expect(migrateLegacySlot(store, 42, storage)).rejects.toThrow(/Quota/);
    expect(storage.getItem(`${LEGACY_DRAWING_PREFIX}${LEGACY_SLOT_PATH}`)).toBe(json);
    expect(storage.getItem(`${LEGACY_VERSIONS_PREFIX}${LEGACY_SLOT_PATH}`)).not.toBeNull();
  });

  it("⚠ a second load finds nothing to move — it is offered ONCE, by the recovery offer", async () => {
    const { storage } = slotWithDrawing();
    const store = new MapStore();
    await migrateLegacySlot(store, 42, storage);
    expect(await migrateLegacySlot(store, 43, storage)).toBe(0);
    expect(store.rows.size).toBe(1);
  });

  it("⚠ EVERY key under the slot's prefix moves, and one that will not parse still moves", async () => {
    const storage = new MemoryStorage();
    storage.setItem(`${LEGACY_DRAWING_PREFIX}older-build.amdr`, "{not json");
    const store = new MapStore();
    expect(await migrateLegacySlot(store, 1, storage)).toBe(1);
    expect([...store.rows.values()][0]!.name).toBe("older-build");
  });

  it("an empty browser moves nothing and changes nothing", async () => {
    const storage = new MemoryStorage();
    storage.setItem(LS_RECENT, "[]");
    expect(await migrateLegacySlot(new MapStore(), 1, storage)).toBe(0);
    expect(storage.getItem(LS_RECENT)).toBe("[]");
  });

  it("missing localStorage moves nothing and does not throw", async () => {
    expect(await migrateLegacySlot(new MapStore(), 1, null)).toBe(0);
    expect(await migrateLegacySlot(new MapStore(), 1, undefined)).toBe(0);
  });
});
