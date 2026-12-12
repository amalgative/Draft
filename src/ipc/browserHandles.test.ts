import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HANDLE_DB,
  HANDLE_DB_VERSION,
  HANDLE_STORE,
  KEEP_HANDLES,
  indexedDbHandles,
  isHandlePath,
  rememberHandle,
  resetHandles,
  useHandleStore,
  type FileHandleLike,
  type HandleRecord,
  type HandleRecords,
} from "./browserHandles";
import {
  amdrRead,
  pickDrawing,
  pickFileToRead,
  pickSaveAs,
  readFileBytes,
  readTextFile,
  resetBrowserDeliveryNote,
  writeFileBytes,
  writeTextFile,
} from "./commands";
import { rememberFile, resetWritten, writtenBytes } from "./browserFiles";
import { delivered } from "../testing/vitestSetup";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";
import { fakeFactory } from "../testing/fakeIndexedDb";
import { appendVersions, readDocument, readVersions, writeDocument } from "../io/amdrSqlite";
import { serialize } from "../io/amdr";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { historyFor } from "../engine/commands/historyFor";
import { AddEntitiesCommand } from "../engine/commands/entityCommands";
import { openCommand, saveAsCommand, saveCommand } from "../commands/file/fileCommands";
import { loadRecent } from "../commands/file/recentFiles";
import {
  activeDocument,
  addDocument,
  documents,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../state/documents";
import { CommandSession } from "../commands/session";
import type { CommandContext } from "../commands/types";
import { t } from "../i18n/t";
import { dropOpens, droppedFrom, handDropped } from "../ui/fileDrop";

/**
 * ## W3 — the drafter's REAL file, in a browser that hands one over
 *
 * ⚠⚠ **Driven through the real commands** — OPEN, SAVE, SAVE AS — with only the
 * BROWSER faked: `showOpenFilePicker`/`showSaveFilePicker` on `globalThis` (as
 * Chromium puts them on `window`) answer fake handles over an in-memory "disk".
 * vitest IS the browser branch (`hasTauri()` is false), so nothing between the
 * command and the handle is stubbed.
 *
 * ⛔ **Every save is checked by reading the FILE's own rows** — the fake disk
 * entry — never by reopening (`tools/web-build-traps.md` §4).
 *
 * ⚠⚠ **What this cannot prove** (`web-build-traps.md` §1): that Chromium's
 * handles behave like these fakes. Permission prompts, `isSameEntry`, the
 * temp-and-swap of `createWritable` and IndexedDB's structured clone of a REAL
 * handle are the specification's behaviour, imitated. The kept-handle store is
 * an in-memory table here, because fake handles are not structured-cloneable;
 * the IndexedDB table itself is tested on its own with plain records.
 */

/* ── a fake disk and its handles ─────────────────────────────────────── */

interface Entry {
  name: string;
  bytes: Uint8Array;
  gone?: boolean;
}

type Perm = Record<"read" | "readwrite", PermissionState>;

interface FakeHandle extends FileHandleLike {
  readonly entry: Entry;
  readonly perm: Perm;
  readonly requested: string[];
  /** Every disk and permission call, in order. */
  readonly events: string[];
  aborted: boolean;
}

function handleOn(
  entry: Entry,
  opts: { perm?: Partial<Perm>; answer?: PermissionState; failWrite?: boolean } = {},
): FakeHandle {
  const perm: Perm = { read: "granted", readwrite: "prompt", ...opts.perm };
  const requested: string[] = [];
  const events: string[] = [];
  const h: FakeHandle = {
    entry,
    perm,
    requested,
    events,
    aborted: false,
    get name() {
      return entry.name;
    },
    getFile: async () => {
      events.push("read");
      if (entry.gone) throw Object.assign(new Error("A requested file could not be found"), { name: "NotFoundError" });
      return { arrayBuffer: async () => entry.bytes.slice().buffer };
    },
    createWritable: async () => {
      events.push("write");
      let staged: Uint8Array | null = null;
      return {
        write: async (data: BufferSource) => {
          if (opts.failWrite) throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" });
          staged = new Uint8Array(data as Uint8Array).slice();
        },
        // ⚠ The swap happens on CLOSE, as Chromium's does — a failed write
        // never touches the entry.
        close: async () => {
          if (staged) entry.bytes = staged;
        },
        abort: async () => {
          h.aborted = true;
        },
      };
    },
    isSameEntry: async (other) => (other as FakeHandle).entry === entry,
    queryPermission: async ({ mode }) => perm[mode],
    requestPermission: async ({ mode }) => {
      requested.push(mode);
      events.push(`ask:${mode}`);
      perm[mode] = opts.answer ?? "granted";
      return perm[mode];
    },
  };
  return h;
}

/** A real `.amdr`, as the drafter's disk holds it. */
async function amdrBytes(name: string, lines: number, seqs: number[] = []): Promise<Uint8Array> {
  const d = new Drawing("d", name);
  for (let i = 0; i < lines; i++) d.add(makeLine(`e${i}`, pt(0, i), pt(10, i), "0"));
  const db = await nodeSqlEngine.open(null);
  writeDocument(db, JSON.stringify(serialize(d)));
  appendVersions(db, log(seqs));
  const bytes = db.bytes();
  db.close();
  return bytes;
}
const log = (seqs: number[]) =>
  JSON.stringify({
    deltas: seqs.map((seq) => ({ seq, label: "Move", time: seq, author: "ada", data: { n: seq } })),
    marks: [],
  });

async function rowsOf(bytes: Uint8Array) {
  const db = await nodeSqlEngine.open(bytes);
  try {
    return { doc: JSON.parse(readDocument(db)), log: JSON.parse(readVersions(db) ?? "null") };
  } finally {
    db.close();
  }
}

/* ── the browser's pickers, and a kept-handle table ─────────────────── */

let openAnswers: FakeHandle[][] = [];
let saveAnswers: (FakeHandle | "cancel")[] = [];
const openAsked: unknown[] = [];
const saveAsked: unknown[] = [];
const abort = () => Object.assign(new Error("The user aborted a request."), { name: "AbortError" });

function chromium(): void {
  vi.stubGlobal("showOpenFilePicker", async (o: unknown) => {
    openAsked.push(o);
    const next = openAnswers.shift();
    if (!next) throw abort();
    return next;
  });
  vi.stubGlobal("showSaveFilePicker", async (o: unknown) => {
    saveAsked.push(o);
    const next = saveAnswers.shift();
    if (!next || next === "cancel") throw abort();
    return next;
  });
}

function memoryRecords(): HandleRecords & { rows: Map<string, HandleRecord> } {
  const rows = new Map<string, HandleRecord>();
  return {
    rows,
    put: async (r) => void rows.set(r.id, r),
    get: async (id) => rows.get(id) ?? null,
    list: async () => [...rows.values()],
    delete: async (id) => void rows.delete(id),
  };
}

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
}

/* ── documents, as the shell makes them ─────────────────────────────── */

function contextFor(doc: DraftDocument, echoes: string[]): CommandContext {
  return {
    drawing: doc.drawing,
    versions: doc.session.versions,
    history: historyFor(doc.drawing),
    echo: (text: string) => echoes.push(text),
  } as unknown as CommandContext;
}

/** A document to type into — the window's first, made as the shell makes one. */
function firstDoc(): DraftDocument {
  const existing = documents()[0];
  if (existing) return existing;
  const drawing = createDrawing();
  return addDocument({
    drawing,
    session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
  });
}

let offShell: () => void = () => {};
let kept: ReturnType<typeof memoryRecords>;

beforeEach(() => {
  resetDocuments();
  resetWritten();
  resetHandles();
  resetBrowserDeliveryNote();
  delivered.length = 0;
  openAnswers = [];
  saveAnswers = [];
  openAsked.length = 0;
  saveAsked.length = 0;
  kept = memoryRecords();
  useHandleStore(kept);
  vi.stubGlobal("localStorage", new MemoryStorage());
  offShell = serveDocuments(() => {
    const drawing = createDrawing();
    return {
      drawing,
      session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
    };
  });
});

afterEach(() => {
  offShell();
  useHandleStore(null);
  vi.unstubAllGlobals();
});

/** OPEN through the real command, the picker answering `handle`. */
async function open(handle: FakeHandle, echoes: string[] = []): Promise<DraftDocument> {
  openAnswers.push([handle]);
  const shell = documents()[0] ?? null;
  const ctx = shell
    ? contextFor(shell, echoes)
    : ({ echo: (text: string) => echoes.push(text) } as unknown as CommandContext);
  await openCommand.run(ctx);
  return activeDocument()!;
}

function drawLine(doc: DraftDocument): void {
  historyFor(doc.drawing).execute(
    new AddEntitiesCommand(doc.drawing, [makeLine(doc.drawing.nextId(), pt(0, 99), pt(5, 99), "0")]),
  );
}

describe("⛔⛔ W3 — OPEN reads the drafter's file, and SAVE writes back INTO it", () => {
  it("⛔ the file on disk changes; nothing is downloaded; the log it held survives", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 2, [1, 2, 3]) };
    const handle = handleOn(plan);
    const doc = await open(handle);
    expect(isHandlePath(doc.drawing.filePath!), "OPEN did not answer a handle token").toBe(true);
    expect(doc.drawing.totalCount).toBe(2);

    drawLine(doc);
    const echoes: string[] = [];
    await saveCommand.run(contextFor(doc, echoes));

    expect(delivered, "a save in place DOWNLOADED as well").toEqual([]);
    const file = await rowsOf(plan.bytes);
    expect(file.doc.entities, "the file on disk does not hold the saved drawing").toHaveLength(3);
    expect(file.log.deltas.map((d: { seq: number }) => d.seq).slice(0, 3)).toEqual([1, 2, 3]);
    // ⚠ Write permission is asked AT THE SAVE (a keypress — a gesture), not at open.
    expect(handle.requested).toEqual(["readwrite"]);
    expect(doc.drawing.modified).toBe(false);
    // ⚠ The echo names the FILE, not the token.
    expect(echoes.join("\n")).toContain("Saved to Plan.amdr");
    expect(echoes.join("\n")).not.toContain("fsa:");
  });

  it("⚠⚠ write permission is asked FIRST — before the disk is read or the engine loads", async () => {
    // The click that began the save is "recent" for seconds only; a request
    // made after a slow first save could be refused for lateness alone.
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1) };
    const handle = handleOn(plan);
    const doc = await open(handle);
    handle.events.length = 0;
    drawLine(doc);
    await saveCommand.run(contextFor(doc, []));
    expect(handle.events[0], handle.events.join(" ")).toBe("ask:readwrite");
    expect(handle.events).toContain("write");
  });

  it("⛔⛔ the NEXT save starts from the DISK — a change made there in between survives", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1, [1]) };
    const doc = await open(handleOn(plan));
    await saveCommand.run(contextFor(doc, []));
    expect(writtenBytes(doc.drawing.filePath!), "the tab kept a copy after writing the real file").toBeUndefined();

    // Somebody else appends to the file's history (another tab, a sync client).
    const db = await nodeSqlEngine.open(plan.bytes);
    appendVersions(db, log([900]));
    plan.bytes = db.bytes();
    db.close();

    drawLine(doc);
    await saveCommand.run(contextFor(doc, []));
    const file = await rowsOf(plan.bytes);
    expect(
      file.log.deltas.map((d: { seq: number }) => d.seq),
      "the second save started from a stale copy and dropped a change on disk",
    ).toContain(900);
  });

  it("⛔⛔ a file picked TWICE opens in ONE tab — `isSameEntry`, not the handle object", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1) };
    const echoes: string[] = [];
    await open(handleOn(plan), echoes);
    const tabs = documents().length;
    // A SECOND handle object over the same file — what a second pick returns.
    await open(handleOn(plan), echoes);
    expect(documents(), "the same file opened in a second tab — two saves, one file").toHaveLength(tabs);
    expect(echoes[echoes.length - 1]).toContain("Plan.amdr is already open");
  });

  it("⛔ …and the gate the other way: another file OF THE SAME NAME gets its own tab", async () => {
    chromium();
    const a: Entry = { name: "Plan.amdr", bytes: await amdrBytes("A", 1) };
    const b: Entry = { name: "Plan.amdr", bytes: await amdrBytes("B", 2) };
    await open(handleOn(a));
    const tabs = documents().length;
    await open(handleOn(b));
    expect(documents(), "two different files shared a tab because their names agree").toHaveLength(tabs + 1);
    expect(activeDocument()!.drawing.totalCount).toBe(2);
  });
});

describe("⛔ W3 — SAVE AS picks a new handle, and says the old file is still there", () => {
  it("writes the NEW file, leaves the old one, and names it — the API has no rename", async () => {
    chromium();
    const old: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1, [1]) };
    const before = old.bytes.slice();
    const doc = await open(handleOn(old));
    const copy: Entry = { name: "Plan v2.amdr", bytes: new Uint8Array() };
    saveAnswers.push(handleOn(copy, { perm: { readwrite: "granted" } }));
    const echoes: string[] = [];
    await saveAsCommand.run(contextFor(doc, echoes));

    expect(new TextDecoder().decode(copy.bytes.subarray(0, 15))).toBe("SQLite format 3");
    expect((await rowsOf(copy.bytes)).doc.entities).toHaveLength(1);
    expect(old.bytes, "SAVE AS changed the file it was saved AWAY from").toEqual(before);
    expect(doc.drawing.filePath).toMatch(/^fsa:.*\/Plan v2\.amdr$/);
    expect(echoes.join("\n")).toContain("Plan.amdr is still where it was");
    expect(echoes.join("\n")).toMatch(/cannot rename/);
    // ⚠ The picker was asked for the drawing's format, under the drawing's name.
    expect(saveAsked[0]).toMatchObject({ suggestedName: `${doc.drawing.name}.amdr` });
  });

  it("⚠ a FIRST save of a new drawing is not a rename, and says nothing about one", async () => {
    chromium();
    const target: Entry = { name: "New.amdr", bytes: new Uint8Array() };
    saveAnswers.push(handleOn(target, { perm: { readwrite: "granted" } }));
    const doc = firstDoc();
    drawLine(doc);
    const echoes: string[] = [];
    await saveCommand.run(contextFor(doc, echoes));
    expect(target.bytes.length).toBeGreaterThan(0);
    expect(echoes.join("\n")).not.toMatch(/still where it was/);
  });

  it("⚠ cancelling either picker is a cancel, not an error", async () => {
    chromium();
    saveAnswers.push("cancel");
    expect(await pickSaveAs("Plan.amdr", "Drawing", "amdr")).toBeNull();
    expect(await pickDrawing()).toBeNull();
  });
});

describe("⛔ W3 — Open Recent after a reload: the real file, with permission asked again", () => {
  async function keptPlan(opts: { answer?: PermissionState } = {}) {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 4) };
    const handle = handleOn(plan, { perm: { read: "prompt" }, ...opts });
    const path = await rememberHandle(handle);
    resetHandles(); // the reload: this visit's map is gone, the kept table is not
    return { plan, handle, path };
  }

  it("reads the file, having ASKED — a restored handle is not granted", async () => {
    const { handle, path } = await keptPlan();
    const json = await amdrRead(path);
    expect(JSON.parse(json!).entities).toHaveLength(4);
    expect(handle.requested).toEqual(["read"]);
  });

  it("⚠ a refusal says so, naming the file and the command that recovers", async () => {
    const { path } = await keptPlan({ answer: "denied" });
    await expect(amdrRead(path)).rejects.toThrow(/not allowed to open "Plan\.amdr".*OPEN/);
  });

  it("⚠ a handle nobody kept is GONE, in words — never read as a missing drawing", async () => {
    const { path } = await keptPlan();
    kept.rows.clear();
    await expect(amdrRead(path)).rejects.toThrow(/"Plan\.amdr" can no longer be reached/);
  });

  it("⚠ a file moved or deleted since is gone too", async () => {
    const { plan, path } = await keptPlan();
    plan.gone = true;
    await expect(amdrRead(path)).rejects.toThrow(/can no longer be reached/);
  });

  it("⚠ picking the same file again after the reload answers the KEPT token", async () => {
    const { plan, path } = await keptPlan();
    expect(await rememberHandle(handleOn(plan))).toBe(path);
  });

  it("⚠ the recent list keeps a handle across the reload and drops an upload", async () => {
    const { path } = await keptPlan();
    const upload = rememberFile({ name: "Up.amdr", arrayBuffer: async () => new ArrayBuffer(0) });
    const deadUpload = "mem:zzz1/Old.amdr";
    const forgotten = "fsa:nobody/Lost.amdr";
    localStorage.setItem("amalgative-draft-recent", JSON.stringify([path, upload, deadUpload, forgotten]));
    expect(await loadRecent()).toEqual([path, upload]);
  });
});

describe("⛔ W3 — a save that cannot complete leaves the drawing UNSAVED and the file intact", () => {
  it("⚠⚠ write permission refused: said, unsaved, nothing lost", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1) };
    const before = plan.bytes.slice();
    const handle = handleOn(plan, { answer: "denied" });
    const doc = await open(handle);
    drawLine(doc);
    const echoes: string[] = [];
    await saveCommand.run(contextFor(doc, echoes));
    expect(echoes.join("\n")).toMatch(/not allowed to save to "Plan\.amdr".*still unsaved/);
    // ⚠ The drafter's sentence, not JavaScript's: no "Save failed: Error: …".
    expect(echoes.join("\n")).not.toMatch(/Error:/);
    expect(doc.drawing.modified, "a refused save marked the drawing saved").toBe(true);
    expect(plan.bytes).toEqual(before);
    // ⚠ Refused BEFORE any work: nothing was written anywhere, so a retry
    // starts clean from the drawing, which is still open and dirty.
    expect(handle.events).not.toContain("write");
    expect(writtenBytes(doc.drawing.filePath!)).toBeUndefined();
  });

  it("⚠ a write that fails part-way ABORTS the stream — the original is intact", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1) };
    const before = plan.bytes.slice();
    const handle = handleOn(plan, { failWrite: true });
    const doc = await open(handle);
    drawLine(doc);
    await saveCommand.run(contextFor(doc, []));
    expect(plan.bytes).toEqual(before);
    expect(handle.aborted, "the failed stream was left to be swapped in").toBe(true);
    expect(doc.drawing.modified).toBe(true);
  });
});

describe("W3 — the handle table", () => {
  it("⛔ its OWN database at version 1, with `onversionchange` — never a bump of recovery's", async () => {
    const f = fakeFactory();
    const table = indexedDbHandles(() => f.factory);
    // ⚠ Plain data, because the fake clones as IndexedDB does and a fake handle
    // has methods — `web-build-traps.md` §1's "fakes are not cloneable".
    const row = { id: "a", path: "fsa:a/P.amdr", handle: { name: "P.amdr" }, usedAt: 1 } as unknown as HandleRecord;
    await table.put(row);
    expect((await table.get("a"))?.path).toBe("fsa:a/P.amdr");
    expect(f.opened[0]).toEqual([HANDLE_DB, 1]);
    expect(HANDLE_DB_VERSION).toBe(1);
    expect(f.stores.has(HANDLE_STORE)).toBe(true);
    expect(f.dbs[0]!.onversionchange, "no versionchange handler — a newer tab would hang").toBeTypeOf("function");
  });

  it("⚠ a table that REFUSES costs Open Recent after a reload, never the open", async () => {
    const f = fakeFactory();
    useHandleStore(indexedDbHandles(() => f.factory));
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1) };
    // The fake clones on put, and a fake handle cannot be cloned: the put rejects.
    const path = await rememberHandle(handleOn(plan));
    expect(isHandlePath(path)).toBe(true);
    expect(JSON.parse((await amdrRead(path))!).entities).toHaveLength(1);
  });

  it("⚠ keeps at most KEEP_HANDLES, dropping the least recently used", async () => {
    for (let i = 0; i <= KEEP_HANDLES; i++) {
      await rememberHandle(handleOn({ name: `F${i}.amdr`, bytes: new Uint8Array() }));
    }
    expect(kept.rows.size).toBe(KEEP_HANDLES);
    expect([...kept.rows.values()].some((r) => r.path.endsWith("/F0.amdr")), "the OLDEST survived").toBe(false);
  });
});

describe("W3 — exports stay downloads; a handle of this visit is written in place", () => {
  it("⚠ writeTextFile to a live handle writes the file", async () => {
    const out: Entry = { name: "Plan.dxf", bytes: new Uint8Array() };
    const path = await rememberHandle(handleOn(out, { perm: { readwrite: "granted" } }));
    await writeTextFile(path, "0\nEOF\n");
    expect(new TextDecoder().decode(out.bytes)).toBe("0\nEOF\n");
  });

  it("⚠ writeFileBytes to a live handle writes the file too", async () => {
    const out: Entry = { name: "Plan.dwg", bytes: new Uint8Array() };
    const path = await rememberHandle(handleOn(out, { perm: { readwrite: "granted" } }));
    await writeFileBytes(path, new Uint8Array([65, 67]));
    expect([...out.bytes]).toEqual([65, 67]);
  });

  it("⛔ a file an IMPORTER chose through the handle picker is read FROM THE DISK — bytes and text", async () => {
    chromium();
    const dxf: Entry = { name: "site.dxf", bytes: new TextEncoder().encode("0\nEOF\n") };
    openAnswers.push([handleOn(dxf)]);
    const path = (await pickFileToRead("Import", "DXF", ["dxf"]))!;
    expect(isHandlePath(path)).toBe(true);
    // A change on disk after the pick is what the read sees.
    dxf.bytes = new TextEncoder().encode("0\nSECTION\n0\nEOF\n");
    expect(await readTextFile(path)).toBe("0\nSECTION\n0\nEOF\n");
    expect((await readFileBytes(path)).length).toBe(dxf.bytes.length);
    expect(openAsked[0]).toMatchObject({ types: [{ accept: { "application/octet-stream": [".dxf"] } }] });
  });

  it("⚠ Chromium's EXPORT still downloads — only Draft's own formats get a save picker", async () => {
    chromium();
    expect(await pickSaveAs("Plan.dxf", "DXF", "dxf")).toBe("Plan.dxf");
    expect(saveAsked).toEqual([]);
  });
});

describe("⛔ Firefox and Safari — upload and download, said ONCE", () => {
  it("⚠ no pickers: SAVE AS answers an upload token, and the first save says it downloaded", async () => {
    // No `chromium()` — the pickers are absent, as in those browsers.
    const path = await pickSaveAs("Plan.amdr", "Drawing", "amdr");
    expect(path).toMatch(/^mem:/);
    const doc = firstDoc();
    drawLine(doc);
    doc.drawing.filePath = path;
    const first: string[] = [];
    await saveCommand.run(contextFor(doc, first));
    expect(delivered).toHaveLength(1);
    expect(first.join("\n")).toMatch(/Saved as a download\. This browser cannot write back/);
    drawLine(doc);
    const second: string[] = [];
    await saveCommand.run(contextFor(doc, second));
    expect(second.join("\n"), "the note repeats on every save").not.toMatch(/Saved as a download/);
  });

  it("⚠ …nor does Chromium when it DOES download (a dropped upload) — it could have saved in place", async () => {
    chromium();
    const doc = firstDoc();
    drawLine(doc);
    doc.drawing.filePath = rememberFile({ name: "Dropped.amdr", arrayBuffer: async () => new ArrayBuffer(0) });
    const echoes: string[] = [];
    await saveCommand.run(contextFor(doc, echoes));
    expect(delivered, "the upload was not downloaded").toHaveLength(1);
    expect(echoes.join("\n")).not.toMatch(/Saved as a download/);
  });

  it("⚠ Chromium says nothing of the kind — its saves are in place", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 1) };
    const doc = await open(handleOn(plan));
    drawLine(doc);
    const echoes: string[] = [];
    await saveCommand.run(contextFor(doc, echoes));
    expect(echoes.join("\n")).not.toMatch(/download/);
  });
});

describe("⛔ a browser's token is SHOWN as its name — in every sentence", () => {
  it("both kinds of token, in any key that substitutes a value", () => {
    expect(t("file.echo.savedTo", { path: "fsa:k3x9/Plan.amdr" })).toBe("Saved to Plan.amdr");
    expect(t("file.echo.savedTo", { path: "mem:k3x9/Plan v2.amdr" })).toBe("Saved to Plan v2.amdr");
  });

  it("⚠ …and ONLY a whole token: desktop paths and a drafter's own text are untouched", () => {
    expect(t("file.echo.savedTo", { path: "/home/ada/fsa:x/Plan.amdr" })).toBe("Saved to /home/ada/fsa:x/Plan.amdr");
    expect(t("file.echo.savedTo", { path: "fsa:Plan.amdr" })).toBe("Saved to fsa:Plan.amdr");
    expect(t("file.echo.savedTo", { path: "C:\\Plans\\mem:1\\Plan.amdr" })).toBe("Saved to C:\\Plans\\mem:1\\Plan.amdr");
  });
});

describe("⛔ W3 — a dropped .amdr OPENS; anything else still IMPORTS", () => {
  const file = (name: string) => ({ name, arrayBuffer: async () => new ArrayBuffer(0) });

  it("routes by OPEN's own list", () => {
    expect(dropOpens("Plan.amdr")).toBe(true);
    expect(dropOpens("PLAN.AMDR")).toBe(true);
    expect(dropOpens("site.dwg")).toBe(false);
    expect(dropOpens("office.amdt")).toBe(false);
  });

  it("⛔ a dropped drawing reaches OPEN — as a HANDLE in Chromium, so SAVE writes it back", async () => {
    chromium();
    const plan: Entry = { name: "Plan.amdr", bytes: await amdrBytes("Plan", 3) };
    const doors: string[] = [];
    const shell = firstDoc();
    await handDropped([{ file: file("Plan.amdr"), handle: Promise.resolve(handleOn(plan)) }, { file: file("site.dxf") }], {
      open: async () => {
        doors.push("open");
        await openCommand.run(contextFor(shell, []));
      },
      import: async () => void doors.push("import"),
    });
    expect(doors).toEqual(["open", "import"]);
    const opened = activeDocument()!;
    expect(opened.drawing.totalCount).toBe(3);
    expect(isHandlePath(opened.drawing.filePath!), "a dropped drawing was opened as an upload").toBe(true);
  });

  it("⚠ a drop OPEN never consumed does not answer the next OPEN typed by hand", async () => {
    chromium();
    await handDropped([{ file: file("stale.amdr") }], { open: async () => {}, import: async () => {} });
    await openCommand.run(contextFor(firstDoc(), []));
    expect(openAsked, "the next OPEN was answered by a stale drop").toHaveLength(1);
  });

  it("⚠ handles are asked for DURING the drop, and only where the browser can also save", () => {
    const asked: string[] = [];
    const item = (name: string) => ({
      kind: "file",
      getAsFileSystemHandle: () => {
        asked.push(name);
        return Promise.resolve({ kind: "file", name });
      },
    });
    const transfer = {
      files: [file("a.amdr"), file("b.dxf")],
      items: [item("a.amdr"), { kind: "string" }, item("b.dxf")],
    } as unknown as DataTransfer;
    // No pickers: an upload, and the handle is not even asked for.
    expect(droppedFrom(transfer).every((d) => d.handle === undefined)).toBe(true);
    expect(asked).toEqual([]);
    chromium();
    const dropped = droppedFrom(transfer);
    // ⚠ Asked synchronously — before any await could empty the list.
    expect(asked).toEqual(["a.amdr", "b.dxf"]);
    expect(dropped.map((d) => d.file.name)).toEqual(["a.amdr", "b.dxf"]);
  });

  it("⚠ a dropped FOLDER falls back to the file rather than a handle Draft cannot use", async () => {
    chromium();
    const transfer = {
      files: [file("Plans")],
      items: [{ kind: "file", getAsFileSystemHandle: () => Promise.resolve({ kind: "directory", name: "Plans" }) }],
    } as unknown as DataTransfer;
    const [d] = droppedFrom(transfer);
    expect(await d!.handle).toBeNull();
  });
});
