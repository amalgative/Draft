import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  amdrAppendVersions,
  amdrDeliver,
  amdrRead,
  amdrReadVersions,
  amdrWrite,
  pickSaveAs,
} from "./commands";
import { rememberFile, resetWritten, writtenBytes } from "./browserFiles";
import { useSqlEngine, useSqlEngineLoader } from "./browserDrawings";
import { delivered } from "../testing/vitestSetup";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";
import { readDocument, readVersions } from "../io/amdrSqlite";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { serialize } from "../io/amdr";

/**
 * ## A drawing file in the browser — written, delivered, reopened (WEB_SCOPE W2)
 *
 * ⚠⚠ **Every assertion about a save reads the DELIVERED FILE's own rows**, not a
 * reopen: `tools/web-build-traps.md` §4 — once a browser has a second store, a
 * reopen can be satisfied by the copy, and a test that reopens would pass with
 * an empty file. `delivered` is what the drafter's browser was handed.
 */

const docOf = (name: string, lines: number): string => {
  const d = new Drawing("d", name);
  for (let i = 0; i < lines; i++) d.add(makeLine(`e${i}`, pt(0, i), pt(10, i), "0"));
  return JSON.stringify(serialize(d));
};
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

beforeEach(() => {
  delivered.length = 0;
  resetWritten();
});
afterEach(() => useSqlEngine(nodeSqlEngine));

describe("⛔⛔ SAVE in a browser hands over a real .amdr", () => {
  it("⛔ the delivered file holds the drawing AND its log, under the drawing's name", async () => {
    const path = (await pickSaveAs("Plan.amdr", "Amalgative drawing", "amdr"))!;
    await amdrWrite(path, docOf("Plan", 3));
    await amdrAppendVersions(path, log([1, 2]));
    await amdrDeliver(path);

    expect(delivered.map((f) => f.name)).toEqual(["Plan.amdr"]);
    const file = await rowsOf(delivered[0]!.bytes);
    expect(file.doc.name).toBe("Plan");
    expect(file.doc.entities).toHaveLength(3);
    expect(file.log.deltas.map((d: { seq: number }) => d.seq)).toEqual([1, 2]);
    // ⚠ And it is SQLite, the desktop's format — not JSON wearing the name.
    expect(new TextDecoder().decode(delivered[0]!.bytes.subarray(0, 15))).toBe("SQLite format 3");
  });

  it("⚠ delivery with nothing written REFUSES — no empty download", async () => {
    await expect(amdrDeliver("mem:zz/Never.amdr")).rejects.toThrow(/Never\.amdr/);
    expect(delivered).toEqual([]);
  });

  it("⚠⚠ two drawings with ONE name, saved in one tab, get two files — no merged history", async () => {
    const a = (await pickSaveAs("Drawing1.amdr", "Amalgative drawing", "amdr"))!;
    const b = (await pickSaveAs("Drawing1.amdr", "Amalgative drawing", "amdr"))!;
    await amdrAppendVersions(a, log([1, 2, 3]));
    await amdrAppendVersions(b, log([1]));
    // A shared path would have stored b's append INTO a's file, where seq 1
    // already exists — and b's drawing would open with a's three steps.
    expect(JSON.parse((await amdrReadVersions(b))!).deltas).toHaveLength(1);
  });
});

describe("⛔⛔ a CHOSEN .amdr, opened and saved again", () => {
  /** A drawing file as the drafter's disk would hand it over. */
  async function chosenFile(): Promise<string> {
    const db = await nodeSqlEngine.open(null);
    const { writeDocument, appendVersions } = await import("../io/amdrSqlite");
    writeDocument(db, docOf("Site", 2));
    appendVersions(db, log([1, 2, 3, 4]));
    const bytes = db.bytes();
    db.close();
    return rememberFile({ name: "Site.amdr", arrayBuffer: async () => bytes.slice().buffer });
  }

  it("reads through the format — the drawing and its log", async () => {
    const path = await chosenFile();
    expect(JSON.parse((await amdrRead(path))!).entities).toHaveLength(2);
    expect(JSON.parse((await amdrReadVersions(path))!).deltas).toHaveLength(4);
  });

  it("⛔⛔ a save STARTS FROM the chosen file, so history the session never loaded survives", async () => {
    // The desktop's `amdr_write` opens the file on disk and rewrites the drawing
    // tables only; the version tables it never touches stay. A browser save that
    // started from an empty database would hand back a file with the drawing and
    // NONE of that history — silently, since the drawing itself looks right.
    const path = await chosenFile();
    await amdrWrite(path, docOf("Site", 5));
    await amdrAppendVersions(path, log([]));
    await amdrDeliver(path);
    const file = await rowsOf(delivered[0]!.bytes);
    expect(file.doc.entities).toHaveLength(5);
    expect(file.log.deltas, "the chosen file's history was dropped by the save").toHaveLength(4);
  });

  it("⚠ reading changes nothing kept — only writes do", async () => {
    const path = await chosenFile();
    await amdrRead(path);
    expect(writtenBytes(path)).toBeUndefined();
  });

  it("⚠ a path this tab neither chose nor wrote is ABSENT, as the desktop answers a missing file", async () => {
    expect(await amdrRead("/home/someone/elsewhere.amdr")).toBeNull();
    expect(await amdrReadVersions("/home/someone/elsewhere.amdr")).toBeNull();
  });
});

/**
 * ⚠ Since the engine SHIPS, the only way it is missing is a LOAD that failed —
 * the `.wasm` fetched on first use, over a connection that dropped, or from a
 * deploy that replaced the files under an open tab. Simulated here by a loader
 * that rejects as `fetch` does.
 */
describe("⛔ an engine that FAILED TO LOAD says so, by name", () => {
  const offline = () => useSqlEngineLoader(async () => Promise.reject(new TypeError("Failed to fetch")));
  afterEach(() => useSqlEngineLoader(null));

  it("⚠ OPEN of a chosen drawing refuses in words naming the file and what to do", async () => {
    const path = rememberFile({ name: "Office.amdr", arrayBuffer: async () => new ArrayBuffer(8) });
    offline();
    await expect(amdrRead(path)).rejects.toThrow(/"Office\.amdr" could not be opened.*try again/);
  });

  it("⚠ SAVE refuses, and says the work is still held", async () => {
    offline();
    await expect(amdrWrite("mem:q/Plan.amdr", docOf("Plan", 1))).rejects.toThrow(
      /"Plan\.amdr" was not saved.*recovery copy/,
    );
    expect(writtenBytes("mem:q/Plan.amdr")).toBeUndefined();
  });

  it("⚠ and a failed load is NOT remembered — the next attempt loads again", async () => {
    let calls = 0;
    useSqlEngineLoader(async () => {
      calls++;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return nodeSqlEngine;
    });
    const path = rememberFile({ name: "Office.amdr", arrayBuffer: async () => new ArrayBuffer(8) });
    await expect(amdrRead(path)).rejects.toThrow(/could not be opened/);
    await expect(amdrRead(path)).rejects.toThrow(/not a database/);
    expect(calls).toBe(2);
  });

  it("⚠ but a file that does not exist needs no engine to be absent", async () => {
    offline();
    expect(await amdrRead("nothing-here.amdr")).toBeNull();
  });
});
