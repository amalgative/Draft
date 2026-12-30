import { describe, expect, it } from "vitest";
import { useSettingsStore, type DraftingSettings } from "../../state/settingsStore";
import { chromeToggleKeys } from "./chromeCommands";
import { DRAFTING_TOGGLES } from "./toggleCommands";
import { FOLD_LISTS } from "../../ui/panels/foldSection";
import { registry } from "../registry";

/**
 * Every settings field, against the code that WRITES it (spec.md §11.1).
 *
 * **This was a sweep to remember, and it is a gate now** — the same promotion
 * §15's alias table got, and for the same reason. `docs/internal/STATUS.md` recorded it as
 * "mechanical, worth running again", it was run by hand twice, and it found
 * several unsettable fields BOTH times: four the first time, four more the
 * second (the per-type snaps, both polar fields, the current dimension style).
 * A ninth turned up a third way, from the Settings panel's own command gate:
 * `textHeight` was read by every TEXT command and written by nothing but TEXT
 * itself, so the only way to change the default was to draw some text.
 *
 * Three times is enough. A sweep that keeps finding the same shape is a test
 * that has not been written yet.
 *
 * **The shape never changes**, which is what makes it worth automating: the
 * engine reads the field on every pointer move or every new dimension, nothing
 * writes it, and NOTHING IS BROKEN — so it stays invisible until a drafter goes
 * looking for the control the spec promised them.
 */

/**
 * Every non-test source file, as text.
 *
 * `?raw` for the same reason `alias15.test.ts` uses it: `npm run build` runs
 * `tsc` over `src` including the tests, and the app's tsconfig has no Node
 * types — correctly, since nothing in a browser app should read a file.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/**
 * The store's own declaration is excluded, and it has to be: it names every key
 * twice — once in the interface, once in the defaults — so including it would
 * make every field look written and the test would assert nothing.
 */
const IGNORED = (path: string) =>
  path.includes(".test.") || path.includes("state/settingsStore");

const BODIES = Object.entries(SOURCES)
  .filter(([p]) => !IGNORED(p))
  .map(([, text]) => text);

/**
 * Fields written by a COMPUTED key, which no search for `field:` can see.
 *
 * `docs/internal/STATUS.md` names this trap by name — "remember the computed-key writers
 * (`chromeCommands`'s factory) and object shorthand, which a naive `field:` grep
 * misses" — so they are resolved from the tables those factories are generated
 * from rather than being excused. That keeps them honest: delete a row from
 * `CHROME_SURFACES` and its field stops being written AND stops being covered
 * here, in one step.
 */
const COMPUTED_WRITERS = new Set<string>([
  // Recorded by the factory as it is called, rather than listed here — a
  // hand-kept copy beside it is the thing that drifts. The FIRST run of this
  // test flagged `showViewCube`, which is settable by VIEWCUBE through exactly
  // this factory and was simply not in the table being consulted: the ViewCube
  // is pane chrome rather than shell chrome, so it is deliberately absent from
  // `CHROME_SURFACES` and the status bar's gear.
  ...chromeToggleKeys().map(String),
  // The drafting toggles write through a local `patch({ field: on })`, which IS
  // a literal key — but they are listed anyway so that a toggle rewritten to a
  // computed key does not silently fall through.
  ...DRAFTING_TOGGLES.map((t) => {
    const src = String(t.set);
    const m = /\{\s*([A-Za-z0-9_]+)\s*:/.exec(src);
    return m ? m[1] : "";
  }).filter(Boolean),
  // The panels' section folds (fix/069, fix/070) write through `useFold`'s
  // `{ [list]: … }`. Read from its table, so a list added there is covered.
  // Found by the gate at 87f53a00, when the Materials panel's literal write
  // moved into the shared hook and the field stopped being seen as written.
  ...FOLD_LISTS,
]);

/**
 * Fields that are DATA rather than settings, each with why.
 *
 * Deliberately explicit. Every entry is a field a drafter cannot change from a
 * settings control and should not be able to — and writing the reason down is
 * what stops this list becoming a way of making the test pass.
 */
const NOT_A_SETTING: Record<string, string> = {
  aliasOverrides: "§11.1's alias table. ALIAS owns it — a map, not a value",
  keyOverrides: "§11.1's keybinding table. KEYBIND owns it — a list, not a value",
  hiddenRibbon: "§11.3's per-tool hiding, written by right-clicking a button and by RIBBONTOOLS",
  ribbonOrder: "User-promoted ribbon panels and tools brought forward from overflow via right-click",
  toolbarOrder:
    "fix/113's order of the toolbars along their edges — a list, written by dragging a toolbar's grip to its place among the others",
  toolbarPalette:
    "fix/121's palette membership — written by dragging a floating toolbar onto another palette, or out of one",
  toolbarFloat:
    "fix/114's floating toolbars' places — fractions of the drawing area, written by dragging a palette's title strip (or a docked grip released over the drawing)",
  lastLayout: "§11.7's dockview arrangement, captured from the shell rather than chosen",
  workspaces: "§11.7's saved arrangements. WORKSPACE owns the table",
  snaps: "§2.5's ten per-type toggles. Covered one level down: every KEY inside it is checked below",
  pointSize: "§5.7's {mode, value} pair, written whole by PDSIZE. Checked one level down",
  bimDefaultPoche: "Seed default for new BIM projects, edited via Settings schema row and per-project/view/print overrides",
  viewportBg2d: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  viewportBg3d: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  sheetBackdropColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  gridMinorColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  gridMajorColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  axisXColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  axisYColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  axisZColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  triadXColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  triadYColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  triadZColor: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  visualStyleBackgrounds: "Edited via Settings → Appearance → Viewport Colors editor (computed-key setDrafting writes)",
  externalCodeEditor: "Edited via Settings → Interface → External Editor schema row (computed-key setDrafting writes)",
  externalCodeEditorCustom: "Edited via Settings → Interface → External Editor schema row (computed-key setDrafting writes)",
  trackpadNav3d: "Edited via Settings schema row (computed-key setDrafting writes)",
};

/**
 * The ARGUMENTS of every settings write in the codebase, as text.
 *
 * ⚠ **Searching whole files was the first version of this, and it was wrong** —
 * badly enough to have made the whole test decorative. `polarIncrement:` matches
 * `DrawingView.tsx`'s `polarIncrement: d.polarIncrement`, which is a READ being
 * passed into a props object, and `constrain.ts`'s `polarIncrement: number`,
 * which is a TYPE DECLARATION. A field that nothing could write would have
 * passed on the strength of somewhere reading it — which is precisely the
 * defect this test exists to catch, so the test would have been blind to its
 * own subject.
 *
 * Only the text INSIDE a write call counts now. Both spellings are collected:
 * `setDrafting(` is the store's own setter, and `patch(` is the one-line local
 * alias `toggleCommands.ts` gives it.
 */
function writeArguments(body: string): string[] {
  const out: string[] = [];
  for (const call of ["setDrafting(", "patch("]) {
    let i = body.indexOf(call);
    while (i !== -1) {
      // Balance from the opening paren, so a nested object or call inside the
      // argument does not end the capture early.
      let depth = 0;
      let j = i + call.length - 1;
      for (; j < body.length; j++) {
        if (body[j] === "(") depth++;
        else if (body[j] === ")") {
          depth--;
          if (depth === 0) break;
        }
      }
      out.push(body.slice(i, j + 1));
      i = body.indexOf(call, j);
    }
  }
  return out;
}

const WRITES = BODIES.flatMap(writeArguments);

/**
 * Is this key written inside an actual write call?
 *
 * ⚠ **`key:` alone is not enough, and `docs/internal/STATUS.md` said so before this was
 * written**: "remember the computed-key writers … and OBJECT SHORTHAND, which a
 * naive `field:` grep misses". `styleCommands.ts` writes
 * `setDrafting({ continuousPolylinePattern })` — shorthand, no colon — and the
 * first tightened version of this test flagged it as unsettable when PLINEGEN
 * has always set it. So a key counts when it is followed by a colon, a comma or
 * the closing brace.
 */
const writtenLiterally = (key: string): boolean => WRITES.some((w) => writeRe(key).test(w));

/**
 * ⚠ **The lookbehind is load-bearing, and a fixture below is why.**
 *
 * `[:,}]` was added so object SHORTHAND counts — `setDrafting({ ltscale })` ends
 * the key with a brace rather than a colon. But that also matches the tail of a
 * READ: `setDrafting({ gridSpacing: d.snapSpacing })` ends `snapSpacing` with
 * ` }` too, which would have called `snapSpacing` written by a call that only
 * writes `gridSpacing`. Refusing a preceding `.` tells shorthand from a member
 * expression, which is the whole difference.
 */
const writeRe = (key: string) => new RegExp(`(?<![.\\w])${key}\\s*[:,}]`);

/**
 * Fields written by a DEDICATED STORE ACTION rather than by `setDrafting`.
 *
 * Exactly two, and they are spec-mandated: §2.4 makes Ortho and Polar mutually
 * exclusive, so turning one on must turn the other off — which a plain field
 * write cannot express. `toggleOrtho` and `togglePolar` are the store actions
 * that do, and `toggleCommands.ts` routes ORTHO and POLAR through them. Listed
 * by hand because there are two of them and the reason is a rule rather than a
 * pattern; if a third appears, that is worth noticing rather than absorbing.
 */
const STORE_ACTION_WRITERS: Record<string, string> = {
  ortho: "toggleOrtho — §2.4's mutual exclusivity, which a field write cannot express",
  polar: "togglePolar — the same rule from the other side",
};

const draftingKeys = (): string[] =>
  Object.keys(useSettingsStore.getInitialState().drafting);

describe("every settings field can be CHANGED by something", () => {
  it("reads the source at all, which a silent zero would hide", () => {
    // If the glob broke, every assertion below would pass vacuously.
    expect(BODIES.length).toBeGreaterThan(100);
    expect(BODIES.some((b) => b.includes("setDrafting"))).toBe(true);
    // And the write-call extraction found some, or every field looks unwritten.
    expect(WRITES.length).toBeGreaterThan(30);
    // And the store itself must be OUT, or every field looks written.
    expect(Object.keys(SOURCES).some((p) => p.includes("state/settingsStore"))).toBe(true);
    expect(BODIES.some((b) => b.includes("interface DraftingSettings"))).toBe(false);
  });

  it("has a writer for every field, or records why it is not a setting", () => {
    const unsettable = draftingKeys().filter(
      (k) =>
        !writtenLiterally(k) &&
        !COMPUTED_WRITERS.has(k) &&
        !(k in STORE_ACTION_WRITERS) &&
        !(k in NOT_A_SETTING),
    );
    expect(
      unsettable,
      "these are READ by the engine and WRITTEN by nothing — the exact shape this sweep " +
        "has found nine times. Give each a command, or record it in NOT_A_SETTING with a reason.",
    ).toEqual([]);
  });

  it("excuses the two NESTED fields only because a COMMAND owns each", () => {
    // `snaps` and `pointSize` are whole-object writes — `setDrafting({ snaps: next })`
    // builds `next` separately, so no individual snap type ever appears inside a
    // write call and no text search can see one.
    //
    // The first version of this test tried to check them key by key anyway and
    // asserted something false. What actually covers them is better and already
    // exists: `unsettable.test.ts` RUNS `OSNAPS` and watches `snaps.nearest`
    // flip — which is the real question, and not one a grep can answer. So this
    // asserts the narrower thing it can: each excused object has a registered
    // command that owns it.
    for (const [field, alias] of [
      ["snaps", "osnaps"],
      ["pointSize", "pdsize"],
    ] as const) {
      expect(field in NOT_A_SETTING, field).toBe(true);
      expect(registry.resolve(alias)?.id, `${field} is excused but ${alias} does not exist`)
        .toBeDefined();
    }
  });

  it("keeps the two writer lists from overlapping", () => {
    // A field in both is a field whose real mechanism nobody is sure of.
    const both = Object.keys(STORE_ACTION_WRITERS).filter(
      (k) => writtenLiterally(k) || COMPUTED_WRITERS.has(k) || k in NOT_A_SETTING,
    );
    expect(both, "these are claimed by two mechanisms at once").toEqual([]);
  });

  it("keeps NOT_A_SETTING honest — an entry that gains a control must leave", () => {
    // The same guard `NOT_BUILT` carries in `alias15.test.ts`. Without it the
    // list rots into a permanent excuse, and the next real gap hides behind an
    // entry that stopped being true a year ago.
    const stale = Object.keys(NOT_A_SETTING).filter((k) => COMPUTED_WRITERS.has(k));
    expect(stale, "these have a writer now and should come off the list").toEqual([]);
  });

  it("makes every excuse say WHY, so none of them is silent", () => {
    // An empty reason is an excuse nobody has to defend, and this list is only
    // worth having while each entry is uncomfortable to read.
    for (const [k, why] of [
      ...Object.entries(NOT_A_SETTING),
      ...Object.entries(STORE_ACTION_WRITERS),
    ]) {
      expect(why.length, `${k} is excused with no reason`).toBeGreaterThan(20);
    }
  });

  it("keeps NOT_A_SETTING tied to the STORE — an entry the store drops must leave too", () => {
    const keys = new Set(draftingKeys());
    const orphans = Object.keys(NOT_A_SETTING).filter((k) => !keys.has(k));
    expect(orphans, "these are no longer fields").toEqual([]);
  });
});

describe("the matcher itself", () => {
  it("tells a WRITE from a field merely mentioned as a value", () => {
    // ⚠ This exists because a mutation survived without it. Loosening the match
    // to a bare word boundary passes every test above, since nothing in the
    // codebase TODAY names a field inside a write call without writing it — so
    // the precision is real but unexercised, which is the same as untested.
    //
    // The shape it guards is one line away: `setDrafting({ gridSpacing: d.snapSpacing })`
    // mentions `snapSpacing` and writes `gridSpacing`, and if `snapSpacing` had
    // no other writer the loose version would call it settable.
    const written = (key: string, text: string) => writeRe(key).test(text);

    expect(written("gridSpacing", "setDrafting({ gridSpacing: d.snapSpacing })")).toBe(true);
    expect(written("snapSpacing", "setDrafting({ gridSpacing: d.snapSpacing })")).toBe(false);
    // Shorthand, both in the middle of a list and at the end of the braces.
    expect(written("ltscale", "setDrafting({ ltscale })")).toBe(true);
    expect(written("ltscale", "setDrafting({ ltscale, other: 1 })")).toBe(true);
    // A prefix must not count: `polar` is its own field beside `polarIncrement`.
    expect(written("polar", "setDrafting({ polarIncrement: 15 })")).toBe(false);
  });
});

describe("what the sweep is actually protecting", () => {
  it("never lets the Settings panel be the ONLY writer", () => {
    // The panel writes through a computed key (`{ [head]: value }`), so it can
    // never satisfy `writtenLiterally` — which is deliberate rather than lucky.
    // §11.1's rule is that a settings surface may never be the only way in, and
    // this is what makes that structural: a field added to the panel and to
    // nothing else still fails the test above.
    //
    // ⚠⚠ **TWO files since 2026-09-07, and the split is why this now checks
    // both.** The computed write moved to `settings/settingPath.ts` when it
    // became generic — `jsxTextChildren` read `<T extends object>` in a `.tsx`
    // file as a JSX text child. **The guarantee is unchanged and its evidence is
    // in a different file**, so asserting only on the panel would have passed a
    // panel that had grown a literal write of its own.
    //
    // ⚠ This anticipated the PANEL moving — *"the panel moved, this test needs
    // to know"* — and not the HELPER moving out of it. A guard anchored on a
    // location survives the move it imagined and not the one that happened.
    const panel = Object.entries(SOURCES).find(([p]) => p.includes("SettingsPanel"));
    expect(panel, "the panel moved — this test needs to know").toBeDefined();
    // ⚠ `endsWith`, not `includes`: `settingPath.test.ts` also contains that
    // substring and `find` takes the first match, so the loose form asserted the
    // computed key was in the TEST file — which it is not, and the check failed
    // for a reason that had nothing to do with the code it guards.
    const path = Object.entries(SOURCES).find(([p]) => p.endsWith("settingPath.ts"));
    expect(path, "the dotted-path helper moved — this test needs to know").toBeDefined();

    // The helper is where the computed key lives.
    expect(path![1]).toContain("[head]: value");
    // And the panel reaches the store ONLY through it: a `setDrafting({ … })`
    // or `setUnits({ … })` written out in the panel would be a literal write and
    // would make a field settable from the panel alone.
    expect(panel![1], "the panel stopped writing through the helper").toContain("write(");
    for (const literal of ["setDrafting({", "setUnits({"]) {
      expect(
        panel![1].includes(literal),
        `the panel writes ${literal} directly — that is a literal write and §11.1's rule is no longer structural`,
      ).toBe(false);
    }
  });
});

/** Named so a failure reads as a list of fields rather than a boolean. */
export type _DraftingSettingsKeys = keyof DraftingSettings;
