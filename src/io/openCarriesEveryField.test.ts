import { beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `amdrRealFile.test.ts`
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error same
import { fileURLToPath } from "node:url";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { amdrRead, amdrWrite } from "../ipc/commands";
import { rememberFile, resetWritten, writtenBytes } from "../ipc/browserFiles";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { BRICK_ID, field, observe, populated } from "../testing/drawingFields";
import { TRUNK, VersionLog, tableRowOf } from "../engine/version/versionLog";
import { appendVersions, writeDocument } from "./amdrSqlite";
import { nodeSqlEngine } from "../testing/nodeSqlEngine";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { resetDocuments } from "../state/documents";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { deserialize, serialize } from "./amdr";

/**
 * ⛔⛔ **EVERY FIELD OF `Drawing` CROSSES OPEN, OR IS NAMED HERE AS NOT MEANT TO.**
 *
 * `adoptFromCoverage.test.ts` asks the right question — does OPEN hand back
 * what the file held — but it asks it of a FIXTURE, and its own notes say twice
 * that *"this gate reaches exactly as far as this fixture does"*. On 2026-09-23
 * that stopped being a warning: §7.5c's image definitions were written by
 * `serialize`, restored by `deserialize`, **and dropped by `adoptFrom`**, and
 * that gate was green because its fixture held no image. Every picture in every
 * opened drawing drew as an empty frame, and the next SAVE made it permanent.
 *
 * ⚠⚠ **So this enumerates the CLASS, not a fixture.** `Object.keys` of a fresh
 * `Drawing` is the list of what a drawing has, and every key must appear in
 * exactly one of the two tables below. **Add a field to `Drawing` and this fails
 * until somebody decides which it is** — which is the decision that was never
 * made for `imageDefsById`, because nothing asked.
 *
 * Then, for every CARRIED field:
 *
 * 1. the fixture must actually populate it (differ from a fresh drawing) — a
 *    field left at its default is a field two absences agree on;
 * 2. the FILE must hold it (the reader's drawing differs from fresh too) — or
 *    the fault is the writer's, which `currentStateRoundTrip.test.ts` covers;
 * 3. after the real `openDrawingAt`, the live drawing must hold what the reader
 *    produced.
 *
 * ⚠ The comparison is against the READER's output rather than the fixture, so
 * that this measures the adopt seam alone: an image definition comes back
 * `loaded: false` by design (`amdr.ts`), and that is the reader's decision, not
 * a loss.
 *
 * 4. ⛔⛔ and the live drawing must equal the ORIGINAL, deeply, table by table —
 *    the one comparison 1–3 never make, and the reason a sub-field the writer
 *    dropped used to vanish from both sides of all three (see
 *    `CHANGED_ON_SAVE` for the measurement and the only differences allowed).
 *
 * ⛔ **WHAT THIS CANNOT SEE:** a field classified NOT_CARRIED wrongly. The
 * classification is a claim a reviewer reads, and nothing checks it.
 *
 * ⚠ There was a third, measured class here until 2026-09-23 — NOT IN THE FILE,
 * with a test proving that setting HPGAPTOL, HPXLINE and ANNOALLVISIBLE changed
 * nothing `serialize` wrote. That was a SAVE defect pinned so it would fail the
 * day it was fixed; it was fixed, and all three are CARRIED now.
 */

/** Carried by OPEN: what the file holds, and what the drafter gets back. */
const CARRIED = [
  "name",
  "model",
  "layoutsById",
  "imageDefsById",
  "materialsById",
  "activeSpaceId",
  "layersById",
  "patternDefs",
  "textStyleTable",
  "dimStyleTable",
  "tableStyleTable",
  "blockTable",
  "plotStyleTablesByName",
  // The drawing's DEFAULT pen table (added 2026-10-06) — a name beside the tables.
  "defaultPlotStyleTableName",
  "activeLayerId",
  "currentElevationValue",
  "currentThicknessValue",
  "currentColorValue",
  "currentLinetypeValue",
  "currentLineweightValue",
  "currentPlotStyleValue",
  "currentHatchValue",
  "currentTextStyleValue",
  "currentDimStyleValue",
  "handleSeq",
  "authorTag",
  "pageSetupList",
  "graph",
  "ucs",
  "views",
  "annotationScaleValue",
  "patternUnitScaleValue",
  "ltscaleValue",
  "gridLimitsValue",
  /**
   * ⛔ HPGAPTOL, HPXLINE and ANNOALLVISIBLE — until 2026-09-23 listed in
   * NOT_CARRIED as "NOT IN THE FILE", each one's own comment calling it drawing
   * state while `amdr.ts` wrote none of them, so every SAVE dropped them. Now
   * written by `serialize`, read by `deserialize` and adopted by `adoptFrom`.
   */
  "gapToleranceValue",
  "hatchConstructionValue",
  "annoAllVisibleValue",
  /**
   * ⛔ The `.amsys` record (2026-10-02) — what makes a drawing a SYSTEM
   * DEFINITION. Dropped at OPEN, a system would reopen as a plain drawing and
   * its next SAVE would write it without the record.
   */
  "systemValue",
  "constraintList",
  /**
   * ⛔ The view the drawing was SAVED with (added 2026-10-02: reopen the saved
   * view). Dropped at OPEN, every drawing would reopen on its extents and the
   * next SAVE would write no view at all.
   */
  "savedViewValue",
  /**
   * ⛔ The last WINDOW plotted from model space (decided 2026-10-06: "Last
   * window" is saved in the drawing). Dropped at OPEN, "Last" would find
   * nothing in a drawing whose file holds one.
   */
  "lastPlotWindowValue",
  "aiCloudConsentValue",
] as const;

/**
 * NOT carried, each with the reason — the live instance's own identity and
 * wiring (the reason `adoptFrom` exists at all), state derived from carried
 * fields, and session modes whose own comments say they are not saved.
 */
const NOT_CARRIED: Record<string, string> = {
  id: "the live document's identity; adoptFrom exists so it does not change",
  filePathValue: "set by openDrawingAt from the PATH, not read from the file",
  displayNameValue: "the tab's name; adoptFrom clears it deliberately",
  graphNodeKeys: "derived from `graph` by registerGraphDependencies",
  deps: "derived; rebuilt as blocks, entities and the graph arrive",
  layoutSeq: "a session counter; freeLayoutId keeps it clear of the file's ids",
  activeViewportId: "a mode — which viewport is being worked through",
  formatMeasurement: "injected wiring of the live instance",
  textStyleOf: "a bound method — `textStyle` as a lookup for a table's walk — not state",
  dirty: "OPEN marks the drawing saved",
  rebuiltUnsaved: "OPEN sets it from what the READER rebuilt (noteRebuiltOnOpen), after markSaved — it is this session's copy disagreeing with the file, not drawing state",
  refreshingAssocViews: "transient re-entrancy guard during live associative view updates",
  edits: "a counter of changes this session has seen, for the autosave scheduler",
  listeners: "the live instance's subscribers — what adoptFrom keeps them for",
  lastCreatedIds: "the last command's result, a session fact",
  annoAutoScale: "a SESSION setting by its own comment",
  sourceEditId: "a mode, NOT saved by its own comment",
  filter: "a mode, NOT saved by its own comment",
  groupSelect: "a mode, NOT saved by its own comment",
  openingCount:
    "a session counter adoptFrom BUMPS rather than copies — it is how the 2D pane learns to frame new contents",
};

/**
 * ## ⛔⛔ The REOPENED drawing against the ORIGINAL — what the three tests above never compare
 *
 * Those three compare the source with a FRESH drawing, the reader with a FRESH
 * drawing, and the live drawing with the READER. **None compares what came back
 * with what went in**, so a sub-field the WRITER drops (or the reader's schema
 * strips) vanishes from BOTH sides of every one of them — a table is "held" as
 * long as it holds anything. Measured on 2026-09-23: deleting `formula` from
 * `copyParamSchema`'s whitelist left all of them green, and only
 * `componentRoundTrip.test.ts` noticed. The same was then measured for eleven
 * more WRITER mutations and three READER ones — across layers, materials, page
 * setups, sheets, named views, plot styles, patterns and components — and all
 * fourteen survived every test in this file. ⚠ Two of them (a page setup's
 * `placement`, a named view's tilted UCS `normal`) survived every test in
 * `src/io`, `src/recovery` and the 34 other test files that import `amdr.ts`.
 * This test kills all fifteen.
 *
 * So this compares, for every CARRIED field, the drawing OPEN leaves live with
 * the ORIGINAL — `populated()` itself for the browser-written file — DEEPLY
 * (`toEqual` over `observe`, blind only to key order and to a key holding
 * `undefined`), one soft assertion per table so a failure names every table
 * that lost something.
 *
 * ⚠ **The desktop-written file's "original" is `input.json` read by THIS
 * reader**, so a field the TypeScript reader strips vanishes from both sides
 * there; the browser-written case, whose original never went near a reader, is
 * the one that sees that. What the desktop case adds is the RUST writer.
 *
 * ### `CHANGED_ON_SAVE` — the only differences allowed, each STATED, not ignored
 *
 * An entry does not skip a path: it asserts what the reopened drawing holds
 * THERE (`becomes`), and only then leaves that path out of the deep compare. So
 * an entry that stops being true fails, rather than hiding a new difference at
 * the same address. ⚠ And every entry must name something the original HOLDS
 * (a test below checks), or it is a claim about nothing.
 */
type Step = string | number;
interface ChangedOnSave {
  readonly field: (typeof CARRIED)[number];
  /** Through `observe`'s output; a string step into an array picks a Map ENTRY by key. */
  readonly path: readonly Step[];
  /** What the reopened drawing holds at `path` — asserted, not assumed. */
  readonly becomes: unknown;
  readonly why: string;
}

const CHANGED_ON_SAVE: readonly ChangedOnSave[] = [
  {
    field: "imageDefsById",
    path: ["img1", "loaded"],
    becomes: false,
    why:
      "`loaded` is a fact about THIS session's filesystem, not about the drawing: `ImageDefRow` " +
      "deliberately does not save it, so a file opened where the picture is missing does not " +
      "claim it is there; it is recomputed on attach (amdr.ts)",
  },
];

function child(v: unknown, step: Step): unknown {
  if (Array.isArray(v)) {
    if (typeof step === "number") return v[step];
    // A Map, as `observe` spells it: [key, value] pairs.
    const entry = v.find((e) => Array.isArray(e) && e[0] === step) as unknown[] | undefined;
    return entry?.[1];
  }
  return v !== null && typeof v === "object" ? (v as Record<string, unknown>)[step] : undefined;
}

const at = (v: unknown, path: readonly Step[]): unknown => path.reduce(child, v);

/** `v` with the LAST step of `path` removed — copied along the path, never mutated. */
function without(v: unknown, path: readonly Step[]): unknown {
  const [step, ...rest] = path;
  if (step === undefined) return v;
  if (Array.isArray(v)) {
    return v.map((e, i) => {
      if (typeof step === "number") return i === step ? without(e, rest) : e;
      return Array.isArray(e) && e[0] === step ? [e[0], without(e[1], rest)] : e;
    });
  }
  if (v === null || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  if (!rest.length) return Object.fromEntries(Object.entries(o).filter(([k]) => k !== step));
  return { ...o, [step]: without(o[step], rest) };
}

/* `observe`, `field` and `populated` live in `testing/drawingFields.ts`, shared with
 * crash recovery's restore test (spec.md 13.3) so both doors are measured by one fixture. */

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

const PATH = "every-field.amdr";

/**
 * ## The INPUT both `.amdr` writers are given for the cross-read fixtures (W2)
 *
 * Used only when regenerating `fixtures/amdr-cross/` —
 * `AMDR_CROSS_WRITE=1 npx vitest run src/io/openCarriesEveryField.test.ts`, then the Rust
 * half (`cargo test --lib regenerate_the_cross_read_fixture -- --ignored` in `src-tauri/`).
 * Committed as `input.json` so each side's test reads a file the OTHER wrote,
 * from an input neither can change under it.
 *
 * - the document: the every-field drawing, plus the four layer fields the
 *   format has no column for (see the PINNED case in `amdrCrossRead.test.ts`);
 * - the log: a row in EVERY version table — deltas on two branches, a mark, a
 *   snapshot, a branch record, a shared high-water mark and the head — so
 *   neither writer can drop a table and still agree with the other.
 */
function crossInput(): { doc: ReturnType<typeof serialize>; versions: ReturnType<VersionLog["serialize"]> } {
  const doc = serialize(populated());
  const walls = doc.layers.find((l) => l?.id === "walls") as Record<string, unknown> | undefined;
  if (!walls) throw new Error("populated() no longer has a 'walls' layer — re-aim the layer extras");
  Object.assign(walls, { transparency: 0.5, plotStyle: "Screened", parent: "0", material: BRICK_ID });

  const log = new VersionLog();
  const a = makeLine("v1", pt(0, 0), pt(10, 0), "0");
  const moved = { ...a, b: pt(20, 0) };
  log.append({ label: "Line", time: 1000, author: "ada", before: [], after: [a] });
  log.append({
    label: "Stretch",
    time: 2000,
    author: "ada",
    before: [a],
    after: [moved],
    tables: { before: [], after: [tableRowOf("layer", { id: "walls", name: "Walls" })] },
  });
  log.mark("issued", "ada");
  log.addSnapshot({ at: 2, entities: [moved], tables: [] });
  log.markShared(TRUNK, "room-7");
  log.createBranch("wip", "sam", 3000);
  log.checkout("wip");
  log.append({ label: "Erase", time: 4000, author: "sam", before: [moved], after: [] });
  const serialized = log.serialize();
  // ⚠ `mark` stamps Date.now(); pinned so a regeneration changes only what changed.
  const versions = { ...serialized, marks: serialized.marks.map((m) => ({ ...m, time: 1500 })) };
  return { doc, versions };
}

/**
 * ⚠⚠ **Where the file comes from — BOTH writers of `.amdr` (WEB_SCOPE W2).**
 *
 * - `browser-written`: `populated()` saved through the browser branch's own
 *   writer (`amdrSqlite.ts`) — the real SQLite format since W2; until then this
 *   test's "file" was JSON in a localStorage slot, a format no drafter's file
 *   was ever in.
 * - `desktop-written`: `fixtures/amdr-cross/desktop-written.amdr`, written by
 *   RUST (`amdr_write` + `amdr_append_versions`) from `input.json`, which is
 *   `populated()` serialised when the fixture was made. **A desktop file opened
 *   by the browser's reader and OPEN path, field by field** — half of W2's
 *   cross-read proof; `amdrCrossRead.test.ts` and the Rust test hold the rest.
 *
 * Either way the file is handed to OPEN as a CHOSEN file — a `mem:` token, the
 * way the browser's picker hands one over — and `read` is what the READER makes
 * of the FILE, not of the DTO that went in.
 */
type From = "browser-written" | "desktop-written";

const CROSS = "../../fixtures/amdr-cross/";
const crossFile = (name: string) => fileURLToPath(new URL(`${CROSS}${name}`, import.meta.url));

/**
 * ▶ **Regenerating `fixtures/amdr-cross/`** — the TypeScript half lives HERE, in
 * a test file, because the source scanners (layout writes, rendered labels) read
 * every non-test file and this is test data. `populated()` itself moved to
 * `testing/drawingFields.ts` so crash recovery's restore test shares it, and the
 * layout-write scan allows that file by name:
 * `AMDR_CROSS_WRITE=1 npx vitest run src/io/openCarriesEveryField.test.ts`
 * rewrites `input.json` and `browser-written.amdr` BEFORE anything below reads
 * them; then the Rust half (`cargo test --lib regenerate_the_cross_read_fixture
 * -- --ignored` in `src-tauri/`) writes `desktop-written.amdr` from that input.
 * Always both. Without the flag this is a no-op — a generator that SKIPPED would
 * break the suite's zero-skipped rule.
 */
// @ts-expect-error no @types/node: `process` is Node's
if ((process.env.AMDR_CROSS_WRITE as string | undefined) === "1") {
  const input = crossInput();
  mkdirSync(crossFile(""), { recursive: true });
  writeFileSync(crossFile("input.json"), `${JSON.stringify(input, null, 1)}\n`);
  const db = await nodeSqlEngine.open(null);
  writeDocument(db, JSON.stringify(input.doc));
  appendVersions(db, JSON.stringify(input.versions));
  writeFileSync(crossFile("browser-written.amdr"), db.bytes());
  db.close();
}

async function fileFor(from: From): Promise<{ source: Drawing; bytes: Uint8Array }> {
  if (from === "desktop-written") {
    const input = JSON.parse(readFileSync(crossFile("input.json"), "utf8")) as { doc: unknown };
    return {
      source: deserialize(input.doc, "source").drawing,
      bytes: new Uint8Array(readFileSync(crossFile("desktop-written.amdr"))),
    };
  }
  const source = populated();
  resetWritten();
  await amdrWrite(PATH, JSON.stringify(serialize(source)));
  return { source, bytes: writtenBytes(PATH)! };
}

/** The file on "disk", the drawing the reader makes of it, and the one OPEN leaves live. */
async function throughOpen(
  from: From,
): Promise<{ fresh: Drawing; source: Drawing; read: Drawing; opened: Drawing }> {
  const { source, bytes } = await fileFor(from);
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  const path = rememberFile({ name: PATH, arrayBuffer: async () => bytes.slice().buffer });

  const opened = new Drawing("opened", "OPENED");
  const session = new CommandSession(opened, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const ctx = {
    drawing: opened,
    versions: session.versions,
    history: historyFor(opened),
    echo: () => {},
  } as unknown as OpenTarget;
  expect(await openDrawingAt(ctx, path), "the fixture did not open at all").toBe(true);
  // The reader's own drawing — read out of the FILE, under the id OPEN gave it.
  const { drawing: read } = deserialize(JSON.parse((await amdrRead(path))!), opened.id);
  return { fresh: createDrawing(), source, read, opened };
}

beforeEach(() => {
  resetDocuments();
});

describe("⛔⛔ every field of Drawing is classified for OPEN", () => {
  it("⛔⛔ Object.keys(new Drawing) is exactly CARRIED + NOT_CARRIED", () => {
    const keys = Object.keys(createDrawing()).sort();
    const classified = [...CARRIED, ...Object.keys(NOT_CARRIED)].sort();
    // ⚠ The message is the instruction: a new field lands here first.
    expect(
      keys,
      "a Drawing field is unclassified (or a classified one is gone) — decide whether OPEN carries it, and add it to CARRIED or NOT_CARRIED",
    ).toEqual(classified);
  });

  it("⚠ no field is in both tables", () => {
    for (const k of CARRIED) expect(NOT_CARRIED[k], `${k} is in both tables`).toBeUndefined();
  });
});

describe.each(["browser-written", "desktop-written"] as const)(
  "⛔⛔ every CARRIED field survives the real OPEN path — a %s file",
  (from) => {
  it("⚠ the fixture populates every carried field — a default is two absences agreeing", async () => {
    const { fresh, source } = await throughOpen(from);
    const unpopulated = CARRIED.filter(
      (k) => JSON.stringify(observe(field(source, k))) === JSON.stringify(observe(field(fresh, k))),
    );
    expect(unpopulated, "populated() leaves these at their defaults").toEqual([]);
  });

  it("⚠ the FILE holds every carried field — otherwise the fault is the writer's", async () => {
    const { fresh, read } = await throughOpen(from);
    const notInFile = CARRIED.filter(
      (k) => JSON.stringify(observe(field(read, k))) === JSON.stringify(observe(field(fresh, k))),
    );
    expect(notInFile, "the reader's drawing has these at their defaults").toEqual([]);
  });

  it("⛔⛔ after openDrawingAt, the live drawing holds what the reader produced — field by field", async () => {
    const { read, opened } = await throughOpen(from);
    const dropped = CARRIED.filter(
      (k) => JSON.stringify(observe(field(opened, k))) !== JSON.stringify(observe(field(read, k))),
    );
    expect(dropped, "OPEN read these from the file and did not hand them over").toEqual([]);
    // And field by field, so a failure shows the values rather than only the name.
    for (const k of CARRIED) expect(observe(field(opened, k)), k).toEqual(observe(field(read, k)));
  });

  it("⛔⛔ the reopened drawing equals the ORIGINAL, table by table and all the way down", async () => {
    const { source, opened } = await throughOpen(from);
    for (const k of CARRIED) {
      let want = observe(field(source, k));
      let got = observe(field(opened, k));
      for (const c of CHANGED_ON_SAVE.filter((c) => c.field === k)) {
        expect.soft(at(got, c.path), `${k} → ${c.path.join(" → ")}: ${c.why}`).toEqual(c.becomes);
        want = without(want, c.path);
        got = without(got, c.path);
      }
      expect
        .soft(got, `${k}: the reopened drawing differs from the ORIGINAL — lost or changed on SAVE or OPEN`)
        .toEqual(want);
    }
  });
},
);

describe("⚠ CHANGED_ON_SAVE excuses only what is there", () => {
  it("⚠ every entry names something the ORIGINAL holds — or it is a claim about nothing", async () => {
    // Against `populated()`, the original the entries are written about.
    const source = populated();
    const empty = CHANGED_ON_SAVE.filter((c) => at(observe(field(source, c.field)), c.path) === undefined);
    expect(
      empty.map((c) => `${c.field} → ${c.path.join(" → ")}`),
      "these allow-list entries point at nothing in populated()",
    ).toEqual([]);
  });
});

/**
 * ⛔⛔ **WAS A PINNED LOSS; NOW FIXED (decided 2026-09-24: fix it now, in
 * 0.6.4): a PLOT STAMP survives SAVE → OPEN.**
 *
 * Found by the deep compare above the day it was written. §13.1a's stamp
 * (`PlotSettings.stamp`, added 2026-08-14) travels with a NAMED page setup and
 * with a sheet's own "Apply to Layout" settings; `plotSet.ts` reads it from the
 * setup to stamp a set. `serialize` wrote it — both are spread whole — but
 * `PlotSettingsRow` in `amdr.ts` named `placement`, `scaleLineweights` and
 * `window` and not `stamp`, so zod stripped it on EVERY open, from either
 * writer, and the next SAVE made that permanent. Fixed ADDITIVELY: the row
 * gained an optional `stamp`, so a file without one opens exactly as before.
 *
 * ⚠ The deep compare above is the guard for every sub-field (`populated()`
 * sets all ten); these state the two places, and the older file, by name.
 */
describe.each(["browser-written", "desktop-written"] as const)(
  "⛔⛔ a plot stamp survives OPEN — a %s file",
  (from) => {
    it("⛔⛔ a named page setup's stamp and a sheet's own stamp both come back whole", async () => {
      const { source, opened } = await throughOpen(from);
      const setupStamp = source.pageSetups()[0]?.stamp;
      const sheetStamp = source.layouts().find((l) => l.id === "layout:7")?.settings?.stamp;
      // Not two absences: the original holds both, and the setup's holds all ten.
      expect(Object.keys(setupStamp ?? {}).length).toBe(10);
      expect(sheetStamp?.enabled).toBe(true);
      expect(opened.pageSetups()[0]?.stamp).toEqual(setupStamp);
      expect(opened.layouts().find((l) => l.id === "layout:7")?.settings?.stamp).toEqual(sheetStamp);
    });
  },
);

describe("⚠ a file written before stamps opens exactly as before", () => {
  it("⚠ no stamp in the file is no stamp after OPEN — and nothing else moves", () => {
    const dto = serialize(populated()) as unknown as {
      pageSetups: Record<string, unknown>[];
      layouts: { id: string; settings?: Record<string, unknown> }[];
    };
    for (const s of dto.pageSetups) delete s.stamp;
    for (const l of dto.layouts) delete l.settings?.stamp;
    const { drawing } = deserialize(dto, "older");
    expect(drawing.pageSetups()[0]).not.toHaveProperty("stamp");
    expect(drawing.layouts().find((l) => l.id === "layout:7")?.settings).not.toHaveProperty("stamp");
    expect(drawing.pageSetups()[0]?.scaleLineweights).toBe(true);
    expect(drawing.pageSetups()).toHaveLength(1);
  });

  it("⚠ a damaged stamp costs the stamp's bad fields, never the setup", () => {
    const dto = serialize(populated()) as unknown as { pageSetups: Record<string, unknown>[] };
    dto.pageSetups[0]!.stamp = { enabled: true, corner: "middle", height: "tall" };
    const { drawing } = deserialize(dto, "damaged");
    expect(drawing.pageSetups()).toHaveLength(1);
    expect(drawing.pageSetups()[0]?.stamp).toEqual({ enabled: true });
  });
});
