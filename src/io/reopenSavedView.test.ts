import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { MODEL_SPACE } from "../engine/scene/layout";
import { amdrWrite } from "../ipc/commands";
import { rememberFile, resetWritten, writtenBytes } from "../ipc/browserFiles";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { resetDocuments } from "../state/documents";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { bus } from "../ipc/bus";
import { tPlural } from "../i18n/t";
import { amdrJson, serialize } from "./amdr";
import { restoreInto } from "../recovery/restore";
import { VersionLog } from "../engine/version/versionLog";
import { openingFor } from "../engine/viewport/openingView";

/**
 * ⛔⛔ **Reopen the saved view** (added 2026-10-02) — through the REAL doors.
 *
 * `openingView.test.ts` decides the view; this proves the doors deliver what it
 * decides from: OPEN (and the recent list, which is OPEN with a known path —
 * `openDrawingAt`) and crash recovery (`restoreInto`), each from a file written
 * by the browser's own SQLite writer. The desktop writer is proved by the
 * cross-read fixture in `openCarriesEveryField.test.ts`, whose `populated()`
 * carries a view on a sheet.
 *
 * ⚠ What none of this reaches is `DrawingView` applying the camera — see
 * `openingView.test.ts` for that boundary.
 */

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

/** A building far from the origin — what opened looking empty. */
function building(): Drawing {
  const d = new Drawing("src", "Clinic");
  d.add(makeLine("a", pt(5000, 3000), pt(5400, 3000), d.activeLayer));
  d.add(makeLine("b", pt(5000, 3000), pt(5000, 3200), d.activeLayer));
  return d;
}

const VIEW = { space: MODEL_SPACE, centre: { x: 5123.5, y: 3077.25 }, halfHeight: 42.5 };

/** Save `source` through the browser writer, then OPEN it into a fresh tab. */
async function saveThenOpen(source: Drawing, name = "clinic.amdr") {
  resetWritten();
  await amdrWrite(name, amdrJson(serialize(source)));
  const bytes = writtenBytes(name)!;
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  const path = rememberFile({ name, arrayBuffer: async () => bytes.slice().buffer });

  const opened = new Drawing("opened", "OPENED");
  const session = new CommandSession(opened, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const echoes: { text: string; kind?: string }[] = [];
  const viewCommands: unknown[] = [];
  const off = bus.on("view:command", (c: unknown) => viewCommands.push(c));
  const ctx = {
    drawing: opened,
    versions: session.versions,
    history: historyFor(opened),
    echo: (text: string, kind?: string) => echoes.push({ text, kind }),
  } as unknown as OpenTarget;
  try {
    expect(await openDrawingAt(ctx, path), "the file did not open at all").toBe(true);
  } finally {
    off();
  }
  return { opened, echoes, viewCommands };
}

beforeEach(() => {
  resetDocuments();
});

describe("⛔⛔ OPEN puts back the view the drawing was saved with", () => {
  it("⛔⛔ the saved view arrives on the live drawing, and the pane opens on it", async () => {
    const source = building();
    source.savedView = VIEW;
    const { opened } = await saveThenOpen(source);
    expect(opened.savedView, "SAVE or OPEN dropped the view").toEqual(VIEW);
    expect(openingFor(opened)).toEqual({ kind: "saved", centre: VIEW.centre, halfHeight: VIEW.halfHeight });
  });

  it("⛔⛔ and the drawing is NOT modified by being opened at it", async () => {
    const source = building();
    source.savedView = VIEW;
    const { opened } = await saveThenOpen(source);
    expect(opened.modified, "a drawing that was only opened asks to be saved").toBe(false);
  });

  it("⛔⛔ OPEN emits no ZOOM Extents of its own — it would land after the saved view and replace it", async () => {
    const source = building();
    source.savedView = VIEW;
    const { viewCommands } = await saveThenOpen(source);
    expect(viewCommands, "OPEN zoomed to extents over the saved view").toEqual([]);
  });
});

describe("⛔⛔ a file with no saved view opens on its EXTENTS, so nothing opens looking empty", () => {
  it("⛔⛔ an older file — written before the view was saved — frames the drawing", async () => {
    const { opened } = await saveThenOpen(building());
    expect(opened.savedView).toBeNull();
    const o = openingFor(opened);
    expect(o.kind, "an older file opened on the origin, a kilometre from the building").toBe("extents");
    expect(o.kind === "extents" && o.bounds).toEqual(opened.extents());
    expect(opened.modified).toBe(false);
  });

  /**
   * §13.2 at the view: OPEN's extents emit used to reach the pane's own note
   * about objects too far out to be framed. The emit is gone; the note is not.
   */
  it("⚠ the objects too far out to be framed are still NAMED — and only on the fallback", async () => {
    const far = building();
    far.add(makeLine("x", pt(10, -5.212298559175138e173), pt(20, -5.212298559175138e173), far.activeLayer));
    const note = tPlural("view.note.implausibleCoords", 1);

    const fallback = await saveThenOpen(far, "far.amdr");
    expect(fallback.echoes.filter((e) => e.text === note), "the loss went unsaid").toHaveLength(1);

    far.savedView = VIEW;
    const saved = await saveThenOpen(far, "far-with-view.amdr");
    expect(saved.echoes.filter((e) => e.text === note), "a saved view is the drafter's own framing").toEqual([]);
  });
});

describe("⛔⛔ crash recovery puts the view back too", () => {
  it("⛔⛔ a restored copy opens on the view it had — the copy is what SAVE would write", () => {
    const source = building();
    source.savedView = VIEW;
    const target = new Drawing("restored", "RESTORED");
    restoreInto(
      { drawing: target, versions: new VersionLog(), history: historyFor(target) },
      { doc: amdrJson(serialize(source)), versions: null },
    );
    expect(target.savedView).toEqual(VIEW);
    expect(openingFor(target).kind).toBe("saved");
  });

  it("⚠ and a copy with no view frames its extents", () => {
    const target = new Drawing("restored", "RESTORED");
    restoreInto(
      { drawing: target, versions: new VersionLog(), history: historyFor(target) },
      { doc: amdrJson(serialize(building())), versions: null },
    );
    expect(openingFor(target).kind).toBe("extents");
  });
});
