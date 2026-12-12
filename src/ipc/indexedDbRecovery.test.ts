import { describe, expect, it } from "vitest";
import {
  RECOVERY_DB,
  RECOVERY_DB_VERSION,
  RECOVERY_STORE,
  indexedDbRecovery,
  type RecoveryRecord,
} from "./indexedDbRecovery";
import { fakeFactory } from "../testing/fakeIndexedDb";

/**
 * ## The IndexedDB store's three promises (WEB_SCOPE W2, `web-build-traps.md` §3)
 *
 * ⚠⚠ **A hand-written fake of the few IndexedDB calls the store makes** — there
 * is no `fake-indexeddb` in this repo and adding one is a dependency decision.
 * The fake is deliberately ADVERSARIAL where the traps are: it fires a request's
 * `onsuccess` BEFORE its transaction completes (so a store resolving on the
 * request is caught), it can fail a transaction AFTER the request succeeded
 * (the quota case), and it can raise `versionchange` and `blocked`.
 *
 * ⛔ What this cannot prove: that a real browser behaves like the fake. The
 * ordering it imitates is the IndexedDB specification's; the store has not been
 * driven in a browser (the preview's licence screen is the owner's to accept).
 */

const tick = () => new Promise((r) => setTimeout(r, 0));

const record = (id: string): RecoveryRecord => ({
  id,
  session: "s",
  origin: "autosave",
  name: id,
  filePath: null,
  autosavedAt: 1,
  lastSavedAt: null,
  doc: "{}",
  versions: null,
});

describe("⛔ the recovery store over IndexedDB", () => {
  it("writes, lists, reads and deletes — at version 1, in its own store", async () => {
    const f = fakeFactory();
    const store = indexedDbRecovery(() => f.factory);
    await store.write(record("a"));
    await store.write(record("b"));
    expect((await store.list()).map((r) => r.id).sort()).toEqual(["a", "b"]);
    expect((await store.read("a"))?.name).toBe("a");
    await store.delete("a");
    expect(await store.read("a")).toBeNull();
    expect(f.opened[0]).toEqual([RECOVERY_DB, 1]);
    expect(RECOVERY_DB_VERSION).toBe(1);
  });

  it("⛔⛔ a write resolves on the TRANSACTION's completion, not the request's success", async () => {
    const f = fakeFactory();
    const store = indexedDbRecovery(() => f.factory);
    await store.write(record("a"));
    // The log shows the order the store waited through.
    expect(f.log.slice(0, 2)).toEqual(["request.success", "tx.complete"]);
    let settled = false;
    const p = store.write(record("b")).then(() => (settled = true));
    await tick();
    await tick();
    expect(f.log).toContain("request.success");
    expect(settled, "the write resolved before its transaction committed").toBe(false);
    await p;
  });

  it("⛔⛔ a transaction that fails AFTER its request succeeded REJECTS — a quota error is not a save", async () => {
    const f = fakeFactory({ failCommit: true });
    const store = indexedDbRecovery(() => f.factory);
    await expect(store.write(record("a"))).rejects.toThrow(/Quota/);
    expect(f.stores.get(RECOVERY_STORE)!.size, "a failed transaction left a row").toBe(0);
  });

  it("⛔⛔ gives way on versionchange — closes, and the next call reopens", async () => {
    const f = fakeFactory();
    const store = indexedDbRecovery(() => f.factory);
    await store.list();
    const first = f.dbs[0]!;
    expect(first.onversionchange, "no versionchange handler — a newer tab would hang").toBeTypeOf("function");
    first.onversionchange!();
    expect(first.closed).toBe(true);
    await store.list();
    expect(f.opened, "the store kept a closed connection").toHaveLength(2);
  });

  it("⛔ a BLOCKED open rejects in words, rather than hanging", async () => {
    const f = fakeFactory({ blocked: true });
    const store = indexedDbRecovery(() => f.factory);
    await expect(store.list()).rejects.toThrow(/Another tab/);
    // ⚠ And it is not cached: the next attempt asks again.
    await expect(store.list()).rejects.toThrow(/Another tab/);
    expect(f.opened).toHaveLength(2);
  });

  it("⚠ no IndexedDB at all REJECTS — never an in-memory stand-in", async () => {
    const store = indexedDbRecovery(() => {
      throw new ReferenceError("indexedDB is not defined");
    });
    await expect(store.write(record("a"))).rejects.toThrow(/indexedDB/);
  });
});
