import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠⚠ The two seams IMPORT reads the world through, recorded rather than raised.
 * `asked` is the extension list the chooser was BUILT with — the half a test
 * that only looks at the return value cannot see.
 */
let picked: string | null = null;
let asked: readonly string[] = [];
/** How many times a chooser was opened — a drop must not open one. */
let pickCalls = 0;
let text = "";

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickFileToRead: vi.fn(async (_use: string, _label: string, extensions: readonly string[]) => {
      asked = extensions;
      pickCalls++;
      return picked;
    }),
    readTextFile: vi.fn(async () => text),
    /**
     * ⚠⚠ **THE SNIFFING SEAM — and since W1 the DXF row's read as well.** A
     * mutation is why it is mocked at all: deleting `markImported` from the
     * by-CONTENT branch survived a run in which the by-EXTENSION deletion was
     * caught at once — because every case drove a file named `.dxf` and none
     * drove one identified by its bytes. *IMPORT has two routes and the covered
     * one made the pair look covered*, which is the same shape that hid the DWG
     * door's copy of this very fix.
     */
    readFileBytes: vi.fn(async () => new Uint8Array([...text].map((c) => c.charCodeAt(0)))),
  };
});

// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { importCommand, importIntoCommand } from "./transferCommands";
import { importFormatFor } from "./importFormats";
import { handDropped } from "../../ui/fileDrop";
import { bus } from "../../ipc/bus";
import {
  activeDocument,
  addDocument,
  documentLabel,
  documents,
  exportBaseName,
  newDocument,
  resetDocuments,
  serveDocuments,
  setActiveDocument,
  shellDocument,
  tabLabel,
  type DraftDocument,
} from "../../state/documents";
import { historyFor } from "../../engine/commands/historyFor";
import { CommandSession } from "../session";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";

/**
 * ⛔⛔ **NOTHING IN THIS REPOSITORY DROVE `importCommand.run` UNTIL THIS FILE.**
 *
 * ⚠⚠ **That gap was invisible because IMPORT's INGREDIENTS are well covered.**
 * `importFormats` has its own suite, `dxfImport` has several, and `mergeDxf` is
 * exercised from a dozen directions — so every part of IMPORT was tested and
 * **the command joining them was not**. It is the same shape that let EXPORT be
 * rewritten from a prompt to a dialog under 2,837 green tests.
 *
 * ⛔⛔ **AND IT NOW CARRIES A DEFECT FIX THAT USED TO LIVE ELSEWHERE.** The
 * ruling (2026-09-09: DWG and DXF should not be options in OPEN, only in
 * IMPORT) deleted OPEN's two convert doors, and those doors were the only
 * callers of `markConverted`. Deleting them left it reachable **from tests
 * only** — a producer with no consumer, with the whole suite still green — and
 * it is the fix for a DWG that stayed open when it was closed. It is
 * `markImported` now and IMPORT calls it; this file is what says so.
 *
 * ⚠ The DXF importer is the real one. A stub standing where the merge runs
 * would let every case below pass with the wiring cut.
 */
const MINIMAL_DXF =
  ["0", "SECTION", "2", "ENTITIES",
   "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "5",
   "0", "ENDSEC", "0", "EOF"].join("\r\n") + "\r\n";

/** A shell that mints a fresh document, as `App` does. */
function serveShell(): () => void {
  return serveDocuments(() => {
    const drawing = createDrawing();
    return {
      drawing,
      session: new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      }),
    };
  });
}

function makeDoc(name: string): DraftDocument {
  const drawing = new Drawing(name, name.toUpperCase());
  return {
    drawing,
    session: new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    }),
  } as DraftDocument;
}

function contextFor(doc: DraftDocument, echoes: string[]): CommandContext {
  return {
    drawing: doc.drawing,
    history: historyFor(doc.drawing),
    versions: doc.session.versions,
    // ⚠ Bound to `doc.drawing` HERE so it is the SHELL's when the shell is the
    // context — which is exactly the mistake `into` makes if it spreads `ctx`
    // and forgets to rebind. A context that minted ids from nowhere in
    // particular could not see that.
    nextId: () => doc.drawing.nextId(),
    echo: (m: string) => echoes.push(m),
  } as unknown as CommandContext;
}

let off: (() => void) | null = null;

/** A DXF with an ENTITIES section and nothing in it — the merge refuses it. */
const EMPTY_DXF = ["0", "SECTION", "2", "ENTITIES", "0", "ENDSEC", "0", "EOF"].join("\r\n") + "\r\n";

beforeEach(() => {
  resetDocuments();
  text = MINIMAL_DXF;
  picked = "/home/me/plans/theirs.dxf";
  pickCalls = 0;
});

afterEach(() => {
  off?.();
  off = null;
});

describe("⛔⛔ IMPORT with nothing open makes its own drawing", () => {
  /**
   * ⛔⛔ **§11.9's GATE WAS THE ENTIRE COST OF THE RULING, and this is the
   * case that says it is paid.** I argued the ruling away once on the
   * grounds that opening a DWG had become three commands — NEW, its dialog,
   * IMPORT. That was true, and it was **IMPORT being refused at the start
   * screen for want of a drawing to merge into**, not the ruling. The objection
   * was about a different file the whole time.
   */
  async function importAtStartScreen(): Promise<{
    said: string;
    made: readonly DraftDocument[];
    shell: Drawing;
  }> {
    off = serveShell();
    const sh = shellDocument();
    expect(sh, "no shell was served — every case below would be vacuous").not.toBeNull();
    const before = new Set(documents());
    const echoes: string[] = [];
    await importCommand.run(contextFor(sh!, echoes));
    return {
      said: echoes.join(" "),
      made: documents().filter((d) => !before.has(d)),
      shell: sh!.drawing,
    };
  }

  it("⚠ the control — it is not refused, and geometry really arrives", async () => {
    const { made, said } = await importAtStartScreen();
    expect(made.length, `IMPORT made no drawing: ${said}`).toBe(1);
    expect(made[0]!.drawing.count, "the merge produced nothing — every case is vacuous")
      .toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **THE SHELL IS NOT DRAWN INTO.** Merging into the start screen's own
   * drawing puts the drafter's file somewhere no window shows — the §11.9
   * refusal existed to prevent exactly that, and removing the refusal without
   * this would have made it silently true instead of loudly false.
   */
  it("⛔⛔ the start screen's own drawing is left empty", async () => {
    const { shell } = await importAtStartScreen();
    expect(shell.count, "the DXF was merged into a drawing nobody can see").toBe(0);
  });

  /**
   * ⛔⛔ **THE REPORTED CLOSE-A-DWG BUG, reachable a second way.** The merge runs
   * through `history.execute`, so the new drawing is dirty the instant it
   * appears and CLOSE asks *"Discard changes?"* — `<No>` by default — about work
   * nobody did. Enter was pressed and the tab stayed.
   */
  it("⛔⛔ the drawing it made is NOT modified", async () => {
    const { made } = await importAtStartScreen();
    expect(
      made[0]!.drawing.modified,
      'CLOSE will ask "Discard changes?" about a file nobody edited',
    ).toBe(false);
  });

  /** ⛔⛔ SAVE must never write Draft's bytes under somebody's `.dxf`. */
  it("⛔⛔ and it does not OWN the file it was read from", async () => {
    const { made } = await importAtStartScreen();
    expect(made[0]!.drawing.filePath, "SAVE will overwrite the drafter's DXF").toBeNull();
  });

  /**
   * ⛔⛔ **THE SECOND ROUTE IN, and a mutation is the only reason it is here.**
   * A file whose extension names no importer is identified by its BYTES, and
   * that branch reaches `importFrom` by a different line — so it needs its own
   * copy of `markImported` and had one that nothing was watching.
   */
  it("⛔⛔ a file identified by its CONTENT gets the same treatment", async () => {
    picked = "/home/me/plans/theirs.bak";
    const { made, said } = await importAtStartScreen();
    expect(made.length, `the sniffer did not identify the DXF: ${said}`).toBe(1);
    expect(made[0]!.drawing.count, "nothing was imported — the case is vacuous")
      .toBeGreaterThan(0);
    expect(
      made[0]!.drawing.modified,
      'CLOSE will ask "Discard changes?" about a sniffed file nobody edited',
    ).toBe(false);
  });

  /**
   * ⛔⛔ **THE IMPORTED ENTITIES TAKE THEIR IDS FROM THE DRAWING THEY LAND IN.**
   *
   * ⚠⚠ **This case exists because the obvious one could not fail.** `into`
   * spreads `ctx`, and `CommandSession` builds `nextId` as
   * `() => this.drawing.nextId()` closed over the SHELL's drawing — so without
   * the rebind the merge advances a counter belonging to a drawing nobody can
   * see. Every earlier case still passed: **both counters start at zero**, so
   * the ids looked right. *A fixture that cannot distinguish confirms whichever
   * side you are on.*
   *
   * ⚠ What makes it visible is asking the NEW drawing for an id afterwards. If
   * the import spent the shell's sequence instead of this one, the very next id
   * this drawing hands out is one an imported entity is already using — a
   * duplicate key inside a single drawing.
   */
  it("⛔⛔ and the NEW drawing's own id sequence is the one that advanced", async () => {
    const { made } = await importAtStartScreen();
    const d = made[0]!.drawing;
    const ids = [...d.all()].map((e) => e.id);
    expect(ids.length, "nothing was imported \u2014 the case is vacuous").toBeGreaterThan(0);

    // \u26a0\u26a0 The WATERMARK, which is what serialization stores. A drawing
    // holding entities with a sequence still at zero has minted none of them.
    expect(
      d.handleWatermark,
      "the drawing holds entities but its own id sequence never moved \u2014 the merge spent another drawing's",
    ).toBeGreaterThan(0);

    // \u26d4\u26d4 And every id is scoped to THIS drawing's author. Ids are
    // `<authorTag>-<seq>`, and two drawings never share a tag \u2014 which is
    // exactly why the collision this case was first written to catch cannot
    // happen, and why the tag is the thing worth asserting instead.
    const tags = new Set(ids.map((id) => id.split("-")[0]));
    const mine = d.nextId().split("-")[0];
    expect(
      [...tags],
      "imported entities are tagged as authored by a drawing that is not this one",
    ).toEqual([mine]);
  });

  /**
   * ⛔⛔ **THE VIEW IS MOVED TO THE GEOMETRY, AND THIS CASE EXISTS BECAUSE THE
   * OTHER TEN PASSED ON A BLANK CANVAS.**
   *
   * ⚠⚠ Driving the built AppImage, importing `basement.dwg` at the start screen
   * reported *"Imported 367 entities, 124 block definitions, 2 sheets, 108
   * layers"* and **drew nothing**. Everything was there — `ZOOM E` brought it up
   * at 0.16x — but a new drawing opens at 40x and a building is nowhere near
   * that view. **The suite could not see it: the view is not part of the
   * document**, so every assertion about entities, layers, sheets and the undo
   * mark was true while the drafter saw an empty screen.
   *
   * ⚠ Asserted as the EVENT rather than a resulting viewport, because the event
   * is where this command's responsibility ends — `zoomExtentsCommand` emits the
   * same one, and the view layer is the thing that owns what "extents" means.
   */
  it("⛔⛔ the view is sent to the geometry — a fresh drawing opens at 40x", async () => {
    const seen: unknown[] = [];
    const offBus = bus.on("view:command", (what: unknown) => seen.push(what));
    try {
      const { made } = await importAtStartScreen();
      expect(made[0]!.drawing.count, "nothing imported — the case is vacuous").toBeGreaterThan(0);
      expect(seen, "the drafter is left looking at empty space").toContain("extents");
    } finally {
      offBus();
    }
  });

  /**
   * ⛔⛔ **A FILE THAT BROUGHT NOTHING LEAVES NO TAB — and moves no view.**
   *
   * ⚠⚠ This case used to assert the opposite: *"an empty new tab is the right
   * outcome for a file with nothing in it."* The merge REFUSES such a file
   * (*"no geometry"*, at error), and since 2026-10-03 a refused file leaves no
   * tab — `openCommand`'s rule, because an empty `DrawingN` under a refusal
   * reads as something having opened. Before this change, measured at
   * `e67db049`: this import at the start screen left one tab behind.
   *
   * ⚠ The `count` guard's own case moved to IMPORT INTO DRAWING below, where an
   * empty drawing can still be merged into and the guard still decides.
   */
  it("⛔⛔ an import that produced no geometry leaves no tab and no zoom", async () => {
    const seen: unknown[] = [];
    const offBus = bus.on("view:command", (what: unknown) => seen.push(what));
    try {
      text = EMPTY_DXF;
      const { made, said } = await importAtStartScreen();
      expect(said, "the fixture was not refused — the case is vacuous").toMatch(/geometry/i);
      expect(made.map((d) => d.drawing.name), "a refused file left an empty tab behind").toEqual([]);
      expect(documents(), "the start screen gained a drawing nobody asked for").toEqual([]);
      expect(seen, "extents of nothing is not a view").toEqual([]);
    } finally {
      offBus();
    }
  });

  it("⚠ the chooser offers every importable extension, dxf and dwg among them", async () => {
    await importAtStartScreen();
    expect(asked).toContain("dxf");
    expect(asked).toContain("dwg");
  });
});

/**
 * ⛔⛔ **THE OTHER HALF, and it is the one a mutation reaches for.** `markImported`
 * clears the undo mark and drops a starter sheet. Doing either to a drawing the
 * drafter opened is **destroying their work rather than tidying ours** — so
 * `made` guards it, and a `markImported(into)` written without that guard passes
 * every case above.
 *
 * ⚠ Until 2026-10-03 this block drove IMPORT with a drawing open, because that
 * was IMPORT's merge. The ruling moved the merge, unchanged, to IMPORT INTO
 * DRAWING — so the block moved with it: the same claims about the same code,
 * reached by its new name.
 */
describe("⛔⛔ IMPORT INTO DRAWING leaves an open drawing owned and dirty", () => {
  async function importInto(d: DraftDocument): Promise<void> {
    off = serveShell();
    await importIntoCommand.run(contextFor(d, []));
  }

  it("⛔⛔ the drawing's own path is NOT cleared", async () => {
    const doc = addDocument(makeDoc("first"));
    doc.drawing.filePath = "/home/me/plans/mine.amdr";
    await importInto(doc);
    expect(
      doc.drawing.filePath,
      "IMPORT unowned the drafter's file — SAVE will now ask where to put it",
    ).toBe("/home/me/plans/mine.amdr");
  });

  it("⛔⛔ and the import is left on the undo stack as the EDIT it is", async () => {
    const doc = addDocument(makeDoc("first"));
    doc.drawing.filePath = "/home/me/plans/mine.amdr";
    await importInto(doc);
    expect(doc.drawing.count, "nothing was imported — the case is vacuous").toBeGreaterThan(0);
    expect(
      doc.drawing.modified,
      "IMPORT marked the drafter's drawing saved — their unsaved work is now discardable in silence",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **AND THE DRAFTER'S OWN VIEW IS NOT YANKED.** Zooming a drawing they
   * already had open — while they are looking at a detail — is worse than the
   * defect the zoom fixes.
   *
   * ⚠⚠ **THIS FIXTURE HAD NOTHING IN IT UNTIL 2026-09-10, AND SO COULD NOT
   * DISTINGUISH.** It set a `filePath` and imported into an EMPTY `Drawing`,
   * which models a drawing nobody could be looking at a detail of. It passed
   * under the `made` guard and it would have passed under a guard that zoomed
   * **every** empty drawing — the two rules it exists to tell apart. *A drawing
   * opened from disk with zero entities is not the case this case is named for.*
   *
   * ⚠ The line is what makes it a test: it is the "detail" in the sentence
   * above, and without it the assertion below is true for the wrong reason.
   */
  it("⛔⛔ importing into an OPEN drawing does not move their view", async () => {
    const seen: unknown[] = [];
    const offBus = bus.on("view:command", (what: unknown) => seen.push(what));
    try {
      const doc = addDocument(makeDoc("first"));
      doc.drawing.filePath = "/home/me/plans/mine.amdr";
      doc.drawing.add(makeLine("theirs", pt(0, 0), pt(1, 1), doc.drawing.activeLayer));
      const before = doc.drawing.count;
      expect(before, "the fixture is empty — this case cannot distinguish").toBeGreaterThan(0);
      await importInto(doc);
      expect(doc.drawing.count, "nothing imported — the case is vacuous").toBeGreaterThan(before);
      expect(seen, "IMPORT moved a view the drafter had placed themselves").toEqual([]);
    } finally {
      offBus();
    }
  });

  /**
   * ⛔⛔ **NEW → IMPORT: THE HALF `made` MISSED, AND IT SHIPPED.**
   *
   * ⚠⚠ **Found by driving the built app, not here.** A drafter clicks *New
   * drawing* on the start screen, then IMPORTs `basement.dwg`, and the canvas is
   * **empty at 40x**: 94.37% background, 4.28% grid, the two axes, and zero
   * drawing ink in 621x472 px. `ZOOM E` then took the background to 84.65% and
   * the distinct colours from 188 to 2612. Byte-identical figures for the DXF,
   * so it is the PATH rather than the reader.
   *
   * ⚠⚠ **Every case in the block above imports at the START SCREEN**, where
   * `made` is true — so the ten of them covered one of the two routes into this
   * code and read as covering both. *The neighbouring hole is the shape this
   * file was written about, one route over.*
   *
   * ⛔ The rule is not `made`. It is **"was there anything to look at before"** —
   * an empty drawing has no view worth preserving, and the drafter gets the
   * original defect verbatim. ⚠ The document half stays on `made` and the case
   * below says so: this drawing is the drafter's own.
   */
  it("⛔⛔ NEW then IMPORT — an empty drawing the drafter made still gets the view", async () => {
    const seen: unknown[] = [];
    const offBus = bus.on("view:command", (what: unknown) => seen.push(what));
    try {
      const doc = addDocument(makeDoc("theirs"));
      expect(doc.drawing.count, "the fixture is not empty — the case is vacuous").toBe(0);
      await importInto(doc);
      expect(doc.drawing.count, "nothing imported — the case is vacuous").toBeGreaterThan(0);
      expect(
        seen,
        "the drafter is left looking at empty space — the a411982b fix reached only the start screen",
      ).toContain("extents");
    } finally {
      offBus();
    }
  });

  /**
   * ⛔⛔ **AND THE DOCUMENT IS STILL THEIRS.** The zoom moved to a different
   * question; `markImported` did NOT. Dropping the starter sheet of a drawing
   * the drafter created, or marking their unsaved import saved, is destroying
   * their work — and this is the case that fails if somebody "finishes the job"
   * by moving both halves together.
   */
  it("⛔⛔ NEW then IMPORT — the view moves and the DOCUMENT is left alone", async () => {
    const doc = addDocument(makeDoc("theirs"));
    await importInto(doc);
    expect(
      doc.drawing.modified,
      "IMPORT marked the drafter's own new drawing saved — their import is now discardable in silence",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **THE `count` GUARD, moved here from the start-screen block.** A file
   * the merge refuses lands nothing, and extents of an empty drawing is not a
   * view — so NEW then a refused IMPORT INTO DRAWING must not zoom. IMPORT can
   * no longer ask this question: it closes a refused file's tab first.
   */
  it("⛔⛔ a refused merge into an EMPTY drawing moves no view", async () => {
    const seen: unknown[] = [];
    const offBus = bus.on("view:command", (what: unknown) => seen.push(what));
    try {
      text = EMPTY_DXF;
      const doc = addDocument(makeDoc("theirs"));
      await importInto(doc);
      expect(doc.drawing.count, "the fixture was not empty after all").toBe(0);
      expect(seen, "extents of an empty drawing is not a view").toEqual([]);
    } finally {
      offBus();
    }
  });

  it("⚠ no second document is minted when one is already open", async () => {
    const doc = addDocument(makeDoc("first"));
    const before = new Set(documents());
    await importInto(doc);
    expect(documents().filter((d) => !before.has(d)).map((d) => d.drawing.name)).toEqual([]);
  });

  /**
   * ⚠⚠ **THE CONTROL FOR THE PAIR ABOVE.** A drawing that arrived dirty and
   * owned would satisfy both of them with `markImported` deleted entirely — so
   * this says the fixture began clean, and the dirtying was IMPORT's doing.
   */
  it("⚠⚠ the fixture really did start clean", () => {
    const doc = makeDoc("first");
    doc.drawing.filePath = "/home/me/plans/mine.amdr";
    expect(doc.drawing.modified, "the fixture was already dirty — the case above is vacuous")
      .toBe(false);
  });
});

/**
 * ⛔⛔ **IMPORT ALWAYS OPENS A NEW TAB, NAMED AFTER THE FILE** — decided 2026-10-03:
 * an imported drawing's tab should carry the name of the file, and importing a
 * second file after the first should open a new tab rather than replace the
 * first, so that several can be open at once.
 *
 * ⚠⚠ Every case here imports with a drawing ALREADY OPEN, because that is the
 * half that changed. At the start screen IMPORT always minted a drawing; with
 * one open it merged into it, under the name `Drawing1`.
 */
describe("⛔⛔ IMPORT with a drawing open opens a NEW tab, named for the file", () => {
  /** Run IMPORT from whichever tab is active, as the command line would. */
  async function importFrom(d: DraftDocument, path: string | null, echoes: string[] = []): Promise<void> {
    picked = path;
    await importCommand.run(contextFor(d, echoes));
  }

  beforeEach(() => {
    off = serveShell();
  });

  it("⛔⛔ two IMPORTs give two tabs, each labelled with its file's name", async () => {
    const mine = addDocument(makeDoc("mine"));
    await importFrom(mine, "/home/me/plans/ground floor.dxf");
    const first = activeDocument()!;
    await importFrom(first, "/home/me/plans/roof.dxf");
    const second = activeDocument()!;

    expect(documents().length, "an IMPORT replaced a tab instead of adding one").toBe(3);
    expect(first, "the first IMPORT did not open a tab of its own").not.toBe(mine);
    expect(second, "the second IMPORT landed in the first one's tab").not.toBe(first);
    expect(documents().map((d) => tabLabel(d.drawing))).toEqual(["MINE", "ground floor", "roof"]);
    // ⚠ The control: the label is not the drawing's own name by coincidence.
    expect(first.drawing.name, "the fixture cannot tell the file's name from the drawing's").not.toBe(
      "ground floor",
    );
  });

  it("⛔⛔ and neither OWNS its file — SAVE must not write over somebody's DXF", async () => {
    const mine = addDocument(makeDoc("mine"));
    await importFrom(mine, "/home/me/plans/ground floor.dxf");
    await importFrom(activeDocument()!, "/home/me/plans/roof.dxf");
    const imported = documents().filter((d) => d !== mine);
    expect(imported.map((d) => d.drawing.filePath)).toEqual([null, null]);
    expect(imported.map((d) => d.drawing.modified), 'CLOSE would ask "Discard changes?"').toEqual([
      false,
      false,
    ]);
  });

  it("⛔⛔ the drawing that was open is left exactly as it was", async () => {
    const mine = addDocument(makeDoc("mine"));
    mine.drawing.filePath = "/home/me/plans/mine.amdr";
    mine.drawing.add(makeLine("theirs", pt(0, 0), pt(1, 1), mine.drawing.activeLayer));
    await importFrom(mine, "/home/me/plans/roof.dxf");
    expect(mine.drawing.count, "IMPORT merged into the drawing that was open").toBe(1);
    expect(mine.drawing.filePath).toBe("/home/me/plans/mine.amdr");
    expect(activeDocument()!.drawing.count, "nothing arrived in the new tab").toBeGreaterThan(0);
  });

  /**
   * ⚠ SAVE AS and EXPORT offer `exportBaseName`, which reads the same label —
   * so the default file name follows the tab rather than `DrawingN`.
   */
  it("⛔ SAVE AS and EXPORT offer the file's name", async () => {
    await importFrom(addDocument(makeDoc("mine")), "/home/me/plans/roof.dxf");
    const d = activeDocument()!.drawing;
    expect(documentLabel(d)).toBe("roof");
    expect(exportBaseName(d)).toBe("roof");
  });

  /**
   * ⛔⛔ **CANCEL MINTS NO TAB.** The drawing is made AFTER the chooser; one made
   * before it would be left behind, empty, every time the drafter changed their
   * mind — the shape `openCommand` was caught in on 2026-09-02.
   */
  it("⛔⛔ Cancel mints no tab — with a drawing open and at the start screen", async () => {
    const mine = addDocument(makeDoc("mine"));
    await importFrom(mine, null);
    expect(pickCalls, "the chooser was never asked — the case is vacuous").toBe(1);
    expect(documents()).toEqual([mine]);

    resetDocuments();
    off = serveShell();
    const sh = shellDocument()!;
    await importFrom(sh, null);
    expect(documents(), "Cancel at the start screen left a drawing behind").toEqual([]);
  });

  /**
   * ⛔⛔ **A REFUSED FILE LEAVES NO TAB**, by both refusal routes: a format the
   * merge refuses (an empty DXF) and a file no importer reads at all (`.rvt`,
   * which IDENTIFY describes). Before 2026-10-03 both left an empty tab at the
   * start screen — measured at `e67db049` by running these cases against it.
   */
  it("⛔⛔ a refused file leaves no tab, and the drafter is put back where they were", async () => {
    const a = addDocument(makeDoc("a"));
    addDocument(makeDoc("b"));
    setActiveDocument(a.drawing.id);
    const echoes: string[] = [];

    text = EMPTY_DXF;
    await importFrom(a, "/home/me/plans/nothing.dxf", echoes);
    expect(echoes.join(" "), "the empty DXF was not refused — the case is vacuous").toMatch(/geometry/i);
    expect(documents().map((d) => d.drawing.name), "a refused file left a tab").toEqual(["A", "B"]);
    expect(activeDocument(), "the drafter was moved off the tab they were on").toBe(a);

    text = "not a model of anything";
    await importFrom(a, "/home/me/plans/house.rvt", echoes);
    expect(documents().map((d) => d.drawing.name), "an unreadable file left a tab").toEqual(["A", "B"]);
    expect(activeDocument()).toBe(a);
  });

  /**
   * ⛔⛔ **A row that THROWS leaves no tab either.** The AI row does, on a file
   * pdf.js cannot parse (`importLanded.test.ts` pins it); a close written only
   * for a `false` return left the tab behind every exception. The error still
   * reaches the caller — the session reports it — rather than being swallowed.
   */
  it("⛔⛔ a row that throws leaves no tab, and the error is not swallowed", async () => {
    const a = addDocument(makeDoc("a"));
    const row = importFormatFor("dxf")!;
    const spy = vi.spyOn(row, "importFrom").mockRejectedValueOnce(new Error("the reader fell over"));
    try {
      await expect(importFrom(a, "/home/me/plans/broken.dxf")).rejects.toThrow("the reader fell over");
      expect(spy, "the row was never reached — the case is vacuous").toHaveBeenCalledTimes(1);
      expect(documents(), "a throwing row left its tab behind").toEqual([a]);
      expect(activeDocument()).toBe(a);
    } finally {
      spy.mockRestore();
    }
  });

  it("⛔⛔ and at the start screen too — refused, the window stays empty", async () => {
    const sh = shellDocument()!;
    text = "not a model of anything";
    const echoes: string[] = [];
    await importFrom(sh, "/home/me/plans/house.rvt", echoes);
    expect(echoes.length, "nothing was said — the refusal is silent").toBeGreaterThan(0);
    expect(documents(), "a refused file at the start screen left a tab").toEqual([]);
    expect(sh.drawing.count).toBe(0);
  });

  /**
   * ⛔⛔ **A DROP IS AN IMPORT**, so it opens a tab too. `fileDrop.ts` arms
   * `preselectImportPath` and runs `file.import`; this drives that function
   * rather than the preselect, so a drop handler that stopped going through
   * IMPORT would fail here.
   */
  it("⛔⛔ dropping two files opens two new tabs, named for them, with no chooser", async () => {
    const mine = addDocument(makeDoc("mine"));
    const file = (name: string) => ({
      file: { name, arrayBuffer: async () => new ArrayBuffer(0) },
    });
    const handed = await handDropped([file("site plan.dxf"), file("detail.dxf")], {
      open: async () => {
        throw new Error("a DXF drop went to OPEN");
      },
      import: () => importCommand.run(contextFor(activeDocument()!, [])),
    });
    expect(handed).toBe(2);
    expect(pickCalls, "a dropped file was asked for again").toBe(0);
    expect(mine.drawing.count, "a drop merged into the drawing that was open").toBe(0);
    expect(documents().map((d) => tabLabel(d.drawing))).toEqual(["MINE", "site plan", "detail"]);
  });
});

/**
 * ⛔⛔ **IMPORT INTO DRAWING is the merge, and it needs a drawing.** It is not on
 * `SAFE_IDS`, so §11.9's gate refuses it at the start screen — before the
 * chooser, and without minting anything.
 */
describe("⛔⛔ IMPORT INTO DRAWING merges, and refuses at the start screen", () => {
  it("⛔⛔ merges into the open drawing and opens no tab", async () => {
    off = serveShell();
    const mine = addDocument(makeDoc("mine"));
    await importIntoCommand.run(contextFor(mine, []));
    expect(documents()).toEqual([mine]);
    expect(mine.drawing.count, "nothing was merged").toBeGreaterThan(0);
    expect(tabLabel(mine.drawing), "the drafter's tab was renamed after the merged file").toBe("MINE");
  });

  it("⛔⛔ is refused at the start screen: no chooser, no tab, nothing in the shell", async () => {
    off = serveShell();
    const sh = shellDocument()!;
    const said = await sh.session.run(importIntoCommand);
    expect(said, "the start screen ran a merge into a drawing nobody can see").toBe("no-drawing");
    expect(pickCalls, "the chooser opened before the refusal").toBe(0);
    expect(documents()).toEqual([]);
    expect(sh.drawing.count).toBe(0);
  });

  it("⚠ the control — IMPORT itself is NOT refused there", async () => {
    off = serveShell();
    const sh = shellDocument()!;
    expect(await sh.session.run(importCommand)).toBeNull();
  });
});

/**
 * ⛔⛔ **GROUP NAMES CLASH ONLY ON A MERGE** — the Q11 ruling (2026-10-03):
 * an incoming DXF group whose name the drawing already uses is renamed and
 * reported. IMPORT INTO DRAWING is a merge, so it renames; IMPORT's fresh tab
 * has no groups, so importing the same file twice says nothing about renaming.
 */
describe("⛔⛔ a DXF group clash is renamed by IMPORT INTO DRAWING and never by IMPORT", () => {
  const GROUPS = readFileSync(new URL("../../../fixtures/ezdxf-groups.dxf", import.meta.url), "utf8") as string;
  const renames = (echoes: string[]) => echoes.filter((e) => /renamed/.test(e));

  it("⛔⛔ IMPORT twice: two tabs, both keep `Doors`, and no rename is reported", async () => {
    off = serveShell();
    text = GROUPS;
    const echoes: string[] = [];
    const mine = addDocument(makeDoc("mine"));
    picked = "/home/me/plans/groups.dxf";
    await importCommand.run(contextFor(mine, echoes));
    await importCommand.run(contextFor(activeDocument()!, echoes));
    const tabs = documents().filter((d) => d !== mine);
    expect(tabs.length).toBe(2);
    for (const d of tabs) {
      expect(d.drawing.groupMembers("Doors").length, "the fixture's Doors did not arrive").toBe(2);
      expect(d.drawing.groupMembers("Doors (2)")).toEqual([]);
    }
    expect(renames(echoes), "IMPORT renamed a group in a tab that had none").toEqual([]);
  });

  it("⛔⛔ IMPORT INTO DRAWING over the same file renames the incoming group and says so", async () => {
    off = serveShell();
    text = GROUPS;
    const echoes: string[] = [];
    const mine = addDocument(makeDoc("mine"));
    picked = "/home/me/plans/groups.dxf";
    await importIntoCommand.run(contextFor(mine, echoes));
    expect(renames(echoes), "the first merge had nothing to clash with").toEqual([]);
    await importIntoCommand.run(contextFor(mine, echoes));
    expect(mine.drawing.groupMembers("Doors").length).toBe(2);
    expect(mine.drawing.groupMembers("Doors (2)").length, "the second Doors was not renamed").toBe(2);
    expect(renames(echoes).length, "the rename was not reported").toBe(1);
  });
});

/**
 * ⛔⛔ **A DOCUMENT NAMED AFTER ITS FILE TAKES NO `DrawingN`** (DRIVE 10-19).
 *
 * In one session: Drawing1, two IMPORTs (each a tab named after its file), one
 * IMPORT that failed (its tab closed), then NEW — and NEW opened `Drawing5`.
 * Every document came from the shell's factory, and the factory numbered every
 * one, so the three import tabs used up 2, 3 and 4 whether or not anybody ever
 * saw them called that. The fix names such a document at creation
 * (`newDocument(named)`), which takes no number; NEW still takes the next one.
 *
 * ⚠ The factory here forwards the name as `App`'s `buildDocument` does — the
 * `serveShell` above ignores its arguments, which is exactly the shape that
 * would let this pass with the wiring cut. And the sequence is module state, so
 * the case compares NEW with the drawing made before it rather than expect 2.
 */
describe("⛔⛔ IMPORT takes no number from the untitled drawings", () => {
  const seq = (d: Drawing) => Number(/^Drawing(\d+)$/.exec(d.name)?.[1]);
  const serveAsApp = () =>
    serveDocuments((scaffolding = false, name?: string) => {
      const drawing = createDrawing(undefined, scaffolding, name);
      return {
        drawing,
        session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
      };
    });

  it("⛔ Drawing1, two IMPORTs and a failed one, then NEW: the next number, not three past it", async () => {
    off = serveAsApp();
    const echoes: string[] = [];
    const first = newDocument()!;
    expect(seq(first.drawing), "the premise: NEW makes a DrawingN").toBeGreaterThan(0);

    text = MINIMAL_DXF;
    picked = "/home/me/plans/ground.dxf";
    await importCommand.run(contextFor(first, echoes));
    picked = "/home/me/plans/upper.dxf";
    await importCommand.run(contextFor(first, echoes));
    text = EMPTY_DXF;
    picked = "/home/me/plans/nothing.dxf";
    await importCommand.run(contextFor(first, echoes));
    expect(echoes.join(" "), "the third IMPORT was not refused — the case is vacuous").toMatch(/geometry/i);
    expect(
      documents().map((d) => documentLabel(d.drawing)),
      "the premise: two tabs named after their files, and none for the refused one",
    ).toEqual([first.drawing.name, "ground", "upper"]);

    const next = newDocument()!;
    expect(seq(next.drawing), "the IMPORTs used up DrawingN numbers").toBe(seq(first.drawing) + 1);
  });

  it("an imported drawing is named after its file underneath too, not a DrawingN nobody sees", async () => {
    off = serveAsApp();
    const first = newDocument()!;
    picked = "/home/me/plans/ground.dxf";
    await importCommand.run(contextFor(first, []));
    expect(activeDocument()!.drawing.name).toBe("ground");
  });
});
