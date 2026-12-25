import { describe, expect, it } from "vitest";

/**
 * ⚠⚠ **WHAT THE DESKTOP SAVE PATH PERSISTS, against what the DTO carries.**
 *
 * `.amdr` has TWO storage backends. `ipc/commands.ts` stores the whole
 * `DocumentDto` in `localStorage` for the browser preview; the DESKTOP build invokes
 * Rust's `amdr_write`, which writes four indexed `document` keys, the `layer` table,
 * the `entity` table — **and `doc`, a blob holding everything else.** On read the
 * tables are overlaid onto that blob, so the rows always win over a blob written by a
 * different build, and every other field comes back untouched.
 *
 * ⚠⚠ **THIS FILE USED TO ASSERT THE OPPOSITE, AND IT WAS WRONG.** It said a drawing
 * saved on the desktop "has lost its block definitions, its SHEETS, its styles, its
 * UNITS … almost everything that makes it a drawing rather than a pile of lines", and
 * listed thirteen fields as casualties. That was true of the writer it was written
 * against; **the `doc` blob fix shipped, and this test went on asserting the defect** —
 * deliberately shaped to stay GREEN while doing so, so nothing ever said otherwise.
 * Its own instruction was *"when Rust is fixed, this test fails with the names of the
 * fields that now survive"*, and it never did, because the list it compared against was
 * hand-maintained on the same side as the claim.
 *
 * ⚠ It also said *"Rust cannot be compiled or checked in a web container"*. It can, and
 * `docs/internal/SERVER_INTEGRATION.md` §12 had already corrected that. **A stale ⚠ is worse than
 * none**, and this file was carrying three.
 *
 * ⚠⚠ **"The reader that settles it is in Rust, not here" — THAT WAS A CLAIM ABOUT
 * THE READER, MISTAKEN FOR THE FORMAT BEING UNREACHABLE, and it is now false.**
 * This file used to end by saying a TypeScript test could only *"notice when the DTO
 * grows a field"*. An `.amdr` is an ordinary SQLite database — `commands/mod.rs` opens
 * it with `rusqlite` — and Node 22 ships `node:sqlite` unflagged. **`amdrRealFile.test.ts`
 * now reads `fixtures/ruler-check.amdr`, assembles it the way `amdr_read` does, and
 * puts it through `deserialize`.** Nothing was blocking that except the sentence.
 *
 * ⚠ Found by applying a lesson from the Editor session — *a blocked item is a claim,
 * and claims rot*. It had the identical case: a `.amed` sidecar called unreachable
 * because its reader is Rust.
 *
 * ⚠⚠ **"still cannot run here — there is no `cargo` on this machine" WAS WRONG, and
 * it was mine.** I checked the HOST's `PATH`. The toolchain lives in the `amdr-build`
 * distrobox, which was up the whole time, and `NEXT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) has carried the
 * exact command for weeks. **`every_field_the_old_writer_dropped_survives_a_round_trip`
 * RUNS AND PASSES**, along with the other 69:
 *   `distrobox enter amdr-build -- bash -lc 'cd .../src-tauri && cargo test --lib'`
 * A claim about a tool, checked in the wrong place — the fourth of that shape in one
 * day, and the only one I asserted twice and passed to another session as fact.
 *
 * What is left HERE is the DTO-shape half: notice when the DTO grows a field, so
 * somebody checks it against the Rust rather than assuming.
 */

/** Read at test time, so the list cannot drift from the schema it describes. */
const AMDR_SOURCE = import.meta.glob("./amdr.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Every top-level field of `DocumentDto`, from the schema itself. */
function dtoFields(): string[] {
  const src = Object.values(AMDR_SOURCE)[0];
  const start = src.indexOf("const DocumentDto = z.object({");
  expect(start, "DocumentDto literal not found — this sweep stopped seeing it").toBeGreaterThan(-1);
  // Stop at the closing `});` of the object literal, so nested schemas below it
  // do not contribute fields that are not the document's own.
  const body = src.slice(start, src.indexOf("\n});", start));
  return [...body.matchAll(/^ {2}([a-zA-Z]+):/gm)].map((m) => m[1]);
}

/**
 * The four keys `amdr_write` INDEXES, plus the two tables it writes.
 *
 * ⚠ Everything else rides the `doc` blob and needs no entry here — which is why this
 * list has stopped growing and the "lost" list below is empty. Hand-transcribed rather
 * than parsed out of the Rust, because a test that parsed it would go green the moment
 * the Rust changed shape rather than the moment it got better.
 */
const INDEXED = ["version", "name", "handleSeq", "activeLayerId", "layers", "entities"];

describe("the desktop .amdr round trip", () => {
  /**
   * Every field the DTO carries today, checked against the Rust by hand.
   *
   * ⚠ **The `doc` blob means a new field survives by DEFAULT**, which is why this is a
   * notice rather than the alarm it used to be. What it still catches is the field that
   * needs more than the blob: one that has to be INDEXED because something queries it
   * without loading the drawing, or one whose name collides with a key `amdr_read`
   * overlays. Both are decisions somebody has to make once, and this is where they are
   * asked to.
   */
  const KNOWN = [
    ...INDEXED,
    /**
     * ⛔ **§16.8's ELEV and §7.1's current appearance, added 2026-09-10** — the
     * drawing state that decides what the NEXT command makes.
     *
     * ⚠⚠ **Both conditions this gate asks for were checked against the RUST, not
     * against this file's replication of it.** `commands/mod.rs` overlays
     * `version`, `name`, `handleSeq` and `activeLayerId`, and moves `layers` and
     * `entities` into tables; **everything else rides the `doc` blob wholesale
     * and nothing queries it without loading the drawing.** None of these six
     * names collides with an overlaid key.
     *
     * ⚠ Measured rather than reasoned: the four real schema-2 `.amdt` templates
     * on this machine were read through the new reader — they load clean, take
     * the defaults, and **their canonical hashes are unchanged**, so the
     * template-refresh mechanism still recognises them as unedited.
     */
    "currentElevation",
    "currentThickness",
    "currentColor",
    "currentLinetype",
    "currentLineweight",
    "currentPlotStyle",
    "currentHatch",
    "author",
    "pageSetups",
    "textStyles",
    "units",
    "dimStyles",
    "tableStyles",
    "blocks",
    "layouts",
    "plotStyleTables",
    "activeSpace",
    "annotationScale",
    /**
     * §7.2's LTSCALE, moved onto the drawing 2026-08-11.
     *
     * ⚠ **Checked against the Rust, which is what this list is for.** It does
     * NOT need indexing: nothing asks a file for its linetype scale without
     * opening it — unlike the version tables, which the chooser reads off disk
     * to draw a tree. And `ltscale` collides with nothing `amdr_read` overlays
     * (`activeLayerId`, `layers`, `entities`), so riding the `doc` blob is the
     * whole of what it needs.
     */
    "ltscale",
    "gridLimits",
    "ucs",
    "views",
    "workspace",
    /**
     * ⛔ The `.amsys` record (*System Definition Spec* §2), added 2026-10-02.
     *
     * ⚠ **Checked against the Rust, and measured through it**: `system` collides
     * with nothing `amdr_read` overlays, and `fixtures/amdr-cross/desktop-written.amdr`
     * was regenerated by `amdr_write` with the record in it — the deep compare in
     * `openCarriesEveryField.test.ts` reads it back whole, unknown fields included.
     * ⚠ It needs no INDEX today: nothing asks a file whether it is a system
     * without opening it. A library listing systems by category (§7) would, and
     * that is the day this row is revisited.
     */
    "system",
    /**
     * §17's node graph, added 2026-09-01.
     *
     * ⚠ **Checked against the Rust, which is what this list is for.** Neither
     * field needs INDEXING: §13.1's cheap-open list is the preview image, the
     * title-block metadata and the xref dependency list, and nothing asks a file
     * for its graph without opening the drawing. And `nodes`/`wires` collide
     * with nothing `amdr_read` overlays (`activeLayerId`, `layers`,
     * `entities`), so riding the `doc` blob is the whole of what they need.
     */
    "nodes",
    "wires",
    /**
     * §7.5c's image definitions, added 2026-09-07.
     *
     * ⚠ **Checked against the Rust rather than assumed, which is what this list
     * is for.** `amdr_write` removes exactly `layers` and `entities` from the
     * blob and keeps the rest under `doc`, so `imageDefs` rides it and survives.
     * The overlaid keys are `version`, `name`, `handleSeq`, `activeLayerId` and
     * `doc` — **no collision.**
     *
     * ⚠ And nothing INDEXES it: §13.1's cheap-open list is the preview, the
     * title-block metadata and the xref dependency list. **An image's path is
     * not on that list today** — a file browser showing which pictures a drawing
     * needs would be a reason to index it, and would be a change here rather
     * than a discovery.
     */
    "imageDefs",
    /**
     * ⛔ **§8.2/§8.5's current TEXT and DIM style, added 2026-09-11** — what the
     * next `TEXT`, `MTEXT` and `DIM` are MADE with, the status bar's half.
     *
     * ⚠⚠ **Both conditions checked against the RUST, not against this file's
     * account of it.** `src-tauri/src/commands/mod.rs` removes `layers` and
     * `entities` into tables and overlays `version`, `name`, `handleSeq` and
     * `activeLayerId` — **neither of these two names collides with any of the
     * six.** And no `.rs` in `src-tauri/` references any `current*` document key
     * at all, so nothing queries them without loading the drawing; they ride the
     * `doc` blob wholesale, which is what this gate asks.
     *
     * ⚠ They are also OMITTED when they hold the default, so a drawing nobody
     * has touched writes neither key and the desktop sees exactly the bytes it
     * saw yesterday. `currentStateRoundTrip.test.ts` asserts that directly.
     */
    "currentTextStyle",
    "currentDimStyle",
/**
     * ⛔ **§7.6's file-supplied hatch pattern definitions, added 2026-09-11.**
     *
     * ⚠⚠ **Both conditions checked against the RUST, not against this file's
     * account of it.** `commands/mod.rs:201-213` removes `layers` and
     * `entities` into tables, overlays `version`, `name`, `handleSeq` and
     * `activeLayerId`, and puts everything else in the `doc` blob wholesale —
     * so `patterns` rides the blob and survives a desktop save untouched.
     * `grep -rn pattern src-tauri/src/` finds no reference to a `patterns`
     * KEY at all (the hits are an unrelated glob helper and a comment), so
     * there is nothing for the name to collide with.
     *
     * ⚠ Nothing queries it without loading the drawing: its only reader is
     * `deserialize`, which hands it straight to `setPatternDefinitions`.
     */
    "patterns",
    /**
     * ⛔ **The stored hatch-pattern unit multiplier, added 2026-09-11** —
     * `ltscale`'s mirror, and it rides the blob exactly as `ltscale` does.
     *
     * ⚠⚠ Both conditions re-checked against the RUST rather than inherited from
     * the entry above: `commands/mod.rs:200-213` still removes only `layers` and
     * `entities` and overlays only `version`, `name`, `handleSeq` and
     * `activeLayerId`. `grep -rn patternUnitScale src-tauri/src/` finds nothing
     * at all, so there is no key to collide with.
     *
     * ⚠ Its only reader is `deserialize`, which sets the drawing's property —
     * nothing queries it without loading the drawing. ⚠ Note `ltscale` HAS a
     * Rust-side round-trip assertion at `mod.rs:2444` and this does not; it is
     * covered by the blob mechanism rather than by its own check.
     */
    "patternUnitScale",
    /**
     * ⛔ **HPGAPTOL, HPXLINE and ANNOALLVISIBLE, added 2026-09-23** — drawing
     * state SAVE had never written.
     *
     * ⚠⚠ Both conditions checked against the RUST: `amdr_write` still removes
     * only `layers` and `entities` into tables and overlays only `version`,
     * `name`, `handleSeq`, `activeLayerId` and `doc`. `grep -rn
     * "gapTolerance\\|hatchConstruction\\|annoAllVisible" src-tauri/src/` finds
     * nothing, so there is no key to collide with and nothing queries them
     * without loading the drawing — they ride the `doc` blob.
     */
    "gapTolerance",
    "hatchConstruction",
    "annoAllVisible",
    /**
     * ⛔ **The MATERIAL TABLE, added 2026-09-23** (`material.ts`, kept not drawn).
     *
     * ⚠⚠ Both conditions checked against the RUST: `amdr_write` still removes
     * only `layers` and `entities` (`commands/mod.rs`, the `rest` blob) and
     * overlays only `version`, `name`, `handleSeq` and `activeLayerId`.
     * `grep -rn material src-tauri/src/` finds nothing at all, so there is no
     * key to collide with and nothing queries it without loading the drawing.
     *
     * ⚠ The entity half — `Entity.material` — needs no entry: an entity is
     * stored whole as the opaque `data` string. ~~**A LAYER-level material would
     * need one**, because the Rust `layer` table is a column list~~ — ✅ the
     * LAYER half (`Layer.material`, 0.6.6) needed none either: it is not a DTO
     * key but a layer field, and the Rust writer keeps every non-column layer
     * field under `layerExtras` generically (`layer_extras_of`, 2026-09-23).
     * `layerFieldsSurvive.test.ts` reads it back out of a file RUST wrote.
     */
    "materials",
    /**
     * ⛔ **The view the drawing was saved with, added 2026-10-02** (the
     * request: reopen the saved view).
     *
     * ⚠⚠ Both conditions checked against the RUST: `amdr_write` still removes
     * only `layers` and `entities` (and re-derives the layer extras) and
     * overlays only `version`, `name`, `handleSeq`, `activeLayerId` and `doc`.
     * `grep -rn savedView src-tauri/src/` finds nothing, so there is no key to
     * collide with, and its only reader is `deserialize` — it rides the `doc`
     * blob, and the desktop-written cross-read fixture proves it does.
     */
    "savedView",
    "aiCloudConsent",
    /**
     * ⛔ **The drawing's DEFAULT pen table, added 2026-10-06** (the plot
     * presets and pen tables).
     *
     * ⚠⚠ Both conditions checked against the RUST: `amdr_write` still removes
     * only `layers` and `entities` (`commands/mod.rs:257-258`) and overlays
     * only `version`, `name`, `handleSeq`, `activeLayerId` and `doc`. `grep -rn
     * defaultPlotStyleTable src-tauri/src/` finds nothing, so there is no key to
     * collide with, and its only reader is `deserialize` — it rides the `doc`
     * blob. ⚠ The colour pen tables need no entry: they are rows of the
     * existing `plotStyleTables` key, which rides the same blob.
     */
    "defaultPlotStyleTable",
    /**
     * ⛔ **The last window plotted from model space, added 2026-10-06** (it was
     * decided that "Last window" is saved in the drawing).
     *
     * ⚠⚠ Both conditions checked against the RUST, as the two above were:
     * `amdr_write` removes only `layers` and `entities` and overlays only
     * `version`, `name`, `handleSeq`, `activeLayerId` and `doc`; `grep -rn
     * lastPlotWindow src-tauri/src/` finds nothing, so there is no key to
     * collide with, and its only reader is `deserialize` — it rides the `doc`
     * blob.
     */
    "lastPlotWindow",
    /**
     * ⛔ **2D geometric & dimensional constraints, added 2026-12-13** (Phase 2).
     *
     * Checked against `src-tauri/src/`: `amdr_write` removes only `layers` and
     * `entities` and overlays `version`, `name`, `handleSeq`, `activeLayerId`
     * and `doc`. No Rust key collides with `constraints`, and it rides the
     * `doc` blob across desktop save/load.
     */
    "constraints",
    /** Live associative 2D projection views on blocks, riding the `doc` blob with no `amdr_read` overlay collision. */
    "assocView",
    "studios",
  ];

  it("⚠ a NEW DTO field is noticed, so somebody checks it against the Rust", () => {
    const unaccounted = dtoFields().filter((f) => !KNOWN.includes(f));
    expect(
      unaccounted,
      "new DocumentDto field(s). They ride the `doc` blob and survive a desktop save " +
        "by default — confirm that is enough (nothing queries them without loading the " +
        "drawing, and the name does not collide with a key `amdr_read` overlays), then " +
        "add them to KNOWN.",
    ).toEqual([]);
  });

  it("⚠ and KNOWN has not gone stale in the other direction", () => {
    // The guard the version of this file that asserted a fixed defect did not have: a
    // list maintained by hand beside the claim it supports goes wrong in BOTH
    // directions, and only one of them was ever checked. A name here that the DTO has
    // dropped is a list nobody has read since the field was removed.
    const phantom = KNOWN.filter((f) => !dtoFields().includes(f));
    expect(phantom, "KNOWN names field(s) the DTO no longer has").toEqual([]);
  });

  it("the four INDEXED keys are all still in the DTO", () => {
    // The other direction, and the one that would actually break a load: `amdr_read`
    // overlays these onto the blob by name. A DTO that renamed `handleSeq` would come
    // back with the Rust's default rather than the drawing's own high-water mark, and
    // the next id minted would collide with one already in the file.
    for (const key of INDEXED) {
      expect(dtoFields(), `the Rust overlays \`${key}\` by name on every read`).toContain(key);
    }
  });

  it("is reading a real schema, not an empty string", () => {
    // The vacuity guard: a glob that matched nothing would make both tests above pass
    // by describing no fields at all.
    expect(dtoFields().length).toBeGreaterThan(15);
    expect(dtoFields()).toContain("entities");
  });
});
