import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠⚠ **EVERY RENDERED `label:`/`title:`/`hint:` IN `src/ui/` CAN REACH A KEY.**
 *
 * The third of the three shapes a drafter-facing string takes in `ui/`, after
 * the rendered ATTRIBUTE (`literalRenderedAttrs`) and the JSX TEXT CHILD
 * (`jsxTextChildren`). This one is a FIELD on an object that something later
 * renders — a menu item, a dropdown option, a context-menu row.
 *
 * ## ⚠⚠ Why this could not be one clean rule
 *
 * A key is reachable in **four different shapes** in this codebase, and I found
 * every one of them by getting a count wrong first:
 *
 * | shape | example | how this sees it |
 * |---|---|---|
 * | a `*Key` sibling on the SAME line | a settings row | ✅ mechanically |
 * | a `*Key` sibling on ANOTHER line of the same object | `properties.ts`'s `{ label: "Radius",\n labelKey: "prop.radius" }` | ✅ by walking to the enclosing braces |
 * | DERIVED from an `id`/`key` sibling | `ACTIVITY_PANELS`, every `CommandDef` | ✅ mechanically |
 * | derived THROUGH A LOOKUP TABLE keyed by the literal itself | `menu.ts`'s `title: "File"` → `MENU_KEYS` in `shellText.ts` | ⛔ **not mechanically — it is a cross-file lookup** |
 *
 * The fourth is why the list below exists rather than a fifth clever rule. It is
 * an **inverted inventory**, held EXACTLY equal from both sides: a new field
 * with no reachable key fails, and one that gains a key must be deleted from it.
 * That is this repository's proven shape for exactly this problem.
 *
 * ## ⚠ What it cannot see
 *
 * - **`src/ui/` only**, not `ui/common` — portable, and a cross-repo change.
 * - **Comments are stripped**, because `shellText.ts` QUOTES `title: "Layers"`
 *   in a docstring describing an old defect, and an unstripped scan reports the
 *   description of a bug as the bug.
 * - **Nothing about the KEY.** A `labelKey` pointing nowhere passes here.
 * - ⚠ `ByLayer`, `ByBlock` and ALL-CAPS runs are canonical typed vocabulary and
 *   are never gaps — the same exemption the other two guards make.
 */
const FIELD = /\b(label|title|hint|note|purpose|summary|caption)\s*:\s*"([^"\\]{2,})"/g;

/**
 * Canonical vocabulary — never translated, in any language.
 *
 * ⚠⚠ **An ALL-CAPS run exempts TWO different things, and it is worth knowing
 * which:** a TYPED command name (`XREF`, `VBRANCH`), and a title-block label
 * that is DRAWN INTO THE DRAWING (`PROJECT`, `SCALE`, `DRAWN BY` in
 * `shippedTemplates.ts`). The second is not app chrome at all — it is content a
 * template produces and the `.amdr` stores, so translating it would make a
 * template emit different drawings per language. **That is a product decision,
 * not a migration.**
 *
 * ⚠ Spaces are allowed for exactly that reason: `PROJECT` and `SCALE` were
 * already exempt and `DRAWN BY` was not, purely because it has a space in it.
 * One row of a five-row table behaving differently from the other four is the
 * kind of inconsistency that gets "fixed" in the wrong direction later.
 *
 * ⚠⚠ **AND A LEADING DIGIT WAS THE SAME INCONSISTENCY AGAIN.** `DXF`, `DWG` and
 * `SVG` were exempt and **`3DM` was not, purely because it starts with a `3`** —
 * `[A-Z][A-Z0-9]*` cannot begin with a digit. It is a file-format name, as
 * canonical and as untranslated as the other three, and allowlisting it as an
 * exception would have made the import table the five-row table above.
 *
 * ⚠ At least one LETTER is still required, so a bare `"42"` is not vocabulary
 * and still has to reach a key. **Verified by re-running the sweep: the flagged
 * list is the same 49 entries it was, plus nothing.**
 */
const CANONICAL = /^(ByLayer|ByBlock|[A-Z0-9]*[A-Z][A-Z0-9]*(\s+[A-Z0-9]+)*)$/;

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

/** The enclosing object literal, by walking out to balanced braces. */
function enclosing(src: string, at: number): string {
  let depth = 0;
  let start = 0;
  for (let i = at; i >= 0; i--) {
    if (src[i] === "}") depth++;
    else if (src[i] === "{") {
      if (depth === 0) {
        start = i;
        break;
      }
      depth--;
    }
  }
  depth = 0;
  let end = src.length - 1;
  for (let i = start + 1; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      if (depth === 0) {
        end = i;
        break;
      }
      depth--;
    }
  }
  return src.slice(start, end + 1);
}

/**
 * ⚠⚠ **The fourth shape, listed because it cannot be computed.** Each of these
 * renders through `menuTitle()`, which looks the literal up in `MENU_KEYS` — a
 * table in ANOTHER file — and `shellText.test.ts` asserts every menu the bar
 * renders has an entry there. **The key is real; it is the DERIVATION that is
 * invisible to a single-file scan.**
 *
 * ⚠ Held exactly equal below, so an eighth menu fails here and a menu that
 * stops existing must be removed.
 *
 * ⚠ **PROVEN in BOTH directions.** Un-keying `SpaceTabs`' *Page setup…* fails
 * the first case naming it; adding an entry here for a menu that does not
 * exist fails the second. Restored, and green.
 */
const DERIVED_THROUGH_A_TABLE = [
  /**
   * ⚠⚠ **`commands/groups.ts` — the ribbon panel captions.** Same fourth shape
   * as the menus: `commandGroupTitle(category, title)` looks the literal up as
   * `group.<category>.<slug>`, and `shellText.test.ts` holds BOTH directions —
   * every group has a key, and every `group.*` key names a group that exists.
   * ⚠ The title is ALSO identity: `hiddenRibbon` persists
   * `groupKey(category, title)`, so translating it in place would un-hide every
   * panel a drafter had hidden the moment they changed language.
   */
  'commands/groups.ts title="3D Views"',
  'commands/groups.ts title="Annotative"',
  'commands/groups.ts title="Appearance"',
  'commands/groups.ts title="Arrays"',
  'commands/groups.ts title="Blocks"',
  'commands/groups.ts title="Booleans"',
  'commands/groups.ts title="Clipboard"',
  'commands/groups.ts title="Constraints"',
  'commands/groups.ts title="Construction"',
  'commands/groups.ts title="Create"',
  'commands/groups.ts title="Curves"',
  'commands/groups.ts title="Dimensions"',
  'commands/groups.ts title="Edit"',
  'commands/groups.ts title="Fields"',
  'commands/groups.ts title="Fill and text"',
  'commands/groups.ts title="From profiles"',
  'commands/groups.ts title="From the model"',
  'commands/groups.ts title="Groups"',
  'commands/groups.ts title="Inquiry"',
  'commands/groups.ts title="Layers"',
  'commands/groups.ts title="Lines"',
  'commands/groups.ts title="Materials"',
  'commands/groups.ts title="Node graph"',
  'commands/groups.ts title="Plot & Setup"',
  'commands/groups.ts title="Prep & Nesting"',
  'commands/groups.ts title="Primitives"',
  'commands/groups.ts title="References"',
  'commands/groups.ts title="Render & Lighting"',
  'commands/groups.ts title="Select"',
  'commands/groups.ts title="Setting out"',
  'commands/groups.ts title="Settings"',
  'commands/groups.ts title="Sheets"',
  'commands/groups.ts title="SubD"',
  'commands/groups.ts title="Suite"',
  'commands/groups.ts title="System"',
  'commands/groups.ts title="Toolpaths"',
  'commands/groups.ts title="Transform"',
  'commands/groups.ts title="Trim and join"',
  'commands/groups.ts title="Circulation & Massing"',
  'commands/groups.ts title="Datum"',
  'commands/groups.ts title="Floors & Roofs"',
  'commands/groups.ts title="IFC Exchange"',
  'commands/groups.ts title="Phasing & Coordination"',
  'commands/groups.ts title="Sheets & Tags"',
  'commands/groups.ts title="Specs"',
  'commands/groups.ts title="Structure"',
  'commands/groups.ts title="Views & Callouts"',
  'commands/groups.ts title="Walls & Openings"',
  /**
   * ⛔⛔ **UNDO LABELS, canonical by the ruling of 2026-08-21.** They are
   * PERSISTED — `versionLog.ts` serialises them into the drawing and
   * `net/applyIncoming.ts` carries them across the collaboration seam, so
   * translating one would give a French drafter and an English colleague
   * different words for the same shared commit.
   *
   * ⚠ `dimCommands`' `patch.label` reaches `new UpdateDimStyleCommand(…, label)`
   * and `booleanCommands`' `VERB[op].title` reaches `ctx.modify(…, title)` —
   * both checked, not assumed. **This is the class I proposed migrating four
   * times in one session before reading the contract.**
   */
  'commands/annotate/dimCommands.ts label="Dimension style arrows"',
  'commands/annotate/dimCommands.ts label="Dimension style fit"',
  'commands/annotate/dimCommands.ts label="Dimension style leader"',
  'commands/annotate/dimCommands.ts label="Dimension style lines"',
  'commands/annotate/dimCommands.ts label="Dimension style text"',
  'commands/annotate/dimCommands.ts label="Dimension style units"',
  'commands/draw3d/booleanCommands.ts title="Intersect"',
  'commands/draw3d/booleanCommands.ts title="Subtract"',
  'commands/draw3d/booleanCommands.ts title="Union"',
  /**
   * ⚠⚠ **NOT RENDERED AT ALL.** `ShippedTemplate.summary` documents what a
   * template is, beside the data that builds it; checked 2026-08-27, nothing
   * outside that file and its test reads it.
   *
   * ⚠ Keying it would FAIL the orphan sweep, which refuses a catalogue entry no
   * `t()` call reaches — so an unrendered string cannot simply be migrated
   * "to be safe". The field carries the same note. **If it gains a reader, it
   * needs a key and this entry must go.**
   *
   * ⚠ The fourth summary is absent because it contains an escaped quote, which
   * the detector's `[^"\\]` character class stops at. A known limit, not a
   * decision — and harmless here, since all four are the same case.
   */
  'commands/file/shippedTemplates.ts summary="decimal inches, ANSI D sheet, 1:1"',
  'commands/file/shippedTemplates.ts summary="millimeters, ISO A1 sheet, 1:100"',
  'commands/file/shippedTemplates.ts summary="millimeters, ISO A3 sheet, 1:1"',
  /**
   * ⚠⚠ **NOT RENDERED — `theme/themes.ts`'s `UI_SCALES` has no reader at all.**
   *
   * ⚠⚠⚠ **This entry exists because I got it wrong first.** I added a `labelKey`
   * to this table and four catalogue keys, the guard went green, and NOTHING A
   * DRAFTER SEES CHANGED — the table is not rendered, so the keys had no reader
   * and no `t()` call resolved them. **That is this guard's one real weakness,
   * and it must be written down: it checks a key is REACHABLE, not that a reader
   * USES it.** `a-key-existing-is-not-a-string-rendering` is the same failure,
   * four times over, and I reproduced it inside the guard written to prevent it.
   *
   * ⚠ Reverted. If the table gains a reader it needs keys AND a reader that uses
   * them, and this entry must go.
   */
  'theme/themes.ts label="Compact"',
  'theme/themes.ts label="Extra large"',
  'theme/themes.ts label="Large"',
  'theme/themes.ts label="Normal"',
  /** ⚠ The menu bar — `menuTitle()` → `MENU_KEYS` in `shellText.ts`. */
  'ui/menu.ts title="Commands"',
  'ui/menu.ts title="Edit"',
  'ui/menu.ts title="File"',
  'ui/menu.ts title="Help"',
  'ui/menu.ts title="Tools"',
  'ui/menu.ts title="View"',
  'ui/menu.ts title="Window"',
] as const;

/**
 * ⚠⚠ **REPO-WIDE, not `ui/`, since 2026-08-27** — the shape is not a `ui/` one.
 * The two sibling guards ARE `ui/`-scoped and correctly so: a rendered ATTRIBUTE
 * and a JSX TEXT CHILD only exist in components, and a repo-wide run of the
 * attribute detector returns **zero** outside `ui/`. A FIELD does not — a menu
 * item, a dropdown option and a template summary are declared in `commands/` and
 * `engine/` and rendered somewhere else entirely.
 *
 * ⛔ Four trees are out of scope, and each for a reason that is not "it is
 * noisy":
 *
 * | tree | why |
 * |---|---|
 * | `i18n/`, `generated/` | the catalogue itself, and generated code |
 * | `ui/common/`, `licensing/`, `updater/` | PORTABLE or VENDORED — a cross-repo contract change (`docs/internal/SHARED_UI_I18N.md`), not a slice |
 * | `engine/commands/` | **the UNDO STACK.** Every `readonly label = "Add sheet"` there is a history label, canonical by ruling and PERSISTED into the version log. Never a gap, and the most dangerous tree to "fix" |
 */
const OUT_OF_SCOPE = [
  "/i18n/",
  "/generated/",
  "/ui/common/",
  "/licensing/",
  "/updater/",
  "/engine/commands/",
];

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? OUT_OF_SCOPE.some((s) => s.includes(`/${e.name}/`) && `${base}${e.name}/`.endsWith(s.slice(1)))
          ? []
          : walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [
              {
                path: `${base}${e.name}`,
                text: readFileSync(new URL(e.name, dir), "utf8") as string,
              },
            ]
          : [],
  );

const inScope = (p: string): boolean => !OUT_OF_SCOPE.some((s) => `/${p}`.includes(s));

const unreachable = (): string[] => {
  const out: string[] = [];
  for (const file of walk(new URL("../", import.meta.url)).filter((f) => inScope(f.path))) {
    const src = stripComments(file.text);
    for (const m of src.matchAll(FIELD)) {
      const [, field, value] = m;
      if (CANONICAL.test(value.trim())) continue;
      const obj = enclosing(src, m.index!);
      if (new RegExp(`\\b${field}Key\\s*:`).test(obj)) continue;
      if (/\b(id|key)\s*:\s*"/.test(obj)) continue;
      out.push(`${file.path} ${field}="${value}"`);
    }
  }
  return [...new Set(out)].sort();
};

describe("⚠⚠ every rendered field in src/ui/ can reach a key", () => {
  it("⚠ the detector really discriminates", () => {
    expect(walk(new URL("../", import.meta.url)).filter((f) => inScope(f.path)).length,
      "the walk found nothing").toBeGreaterThan(200);

    const reach = (src: string): boolean => {
      const clean = stripComments(src);
      const m = [...clean.matchAll(FIELD)][0];
      if (!m) return true;
      if (CANONICAL.test(m[2].trim())) return true;
      const obj = enclosing(clean, m.index!);
      return new RegExp(`\\b${m[1]}Key\\s*:`).test(obj) || /\b(id|key)\s*:\s*"/.test(obj);
    };

    // ⚠ All four shapes, as the codebase actually writes them.
    expect(reach('const a = { label: "Marker color", labelKey: "settings.markerColor.label" };')).toBe(true);
    expect(reach('const a = {\n  label: "Radius",\n  labelKey: "prop.radius",\n  get: 1,\n};')).toBe(true);
    expect(reach('const a = { id: "layers", label: "Layers", icon: 1 };')).toBe(true);
    expect(reach('const a = { label: "ByLayer", value: 1 };'), "canonical vocabulary").toBe(true);

    // ⛔ And the shape it must REFUSE — a bare rendered label.
    expect(reach('const a = { label: "Page setup…", onClick: f };')).toBe(false);
    expect(reach('const a = { title: "Choose Template", mode: "open" };')).toBe(false);

    // ⚠⚠ A docstring QUOTING the defect is not the defect. `shellText.ts`
    // describes `title: "Layers"` in prose and was reported as an offender by
    // the first draft of this scan.
    expect(reach('/** ⚠ App.tsx built its layout with title: "Layers" written out. */')).toBe(true);
  });

  it("⚠⚠ and nothing renders a field with no key — a NEW one fails here", () => {
    expect(
      unreachable(),
      "these render English in every language: give the object a `*Key` sibling, or an `id` a " +
        "key can be derived from",
    // ⚠ Sorted for the comparison, grouped BY REASON in the source. A list a
    // reader cannot see the reasoning of is the folk knowledge this repository
    // keeps warning about.
    ).toEqual([...DERIVED_THROUGH_A_TABLE].sort());
  });

  /** ⚠ The other direction, so the list cannot rot. */
  it("⚠ and every listed exception is still unreachable", () => {
    const actual = new Set(unreachable());
    expect(
      DERIVED_THROUGH_A_TABLE.filter((f) => !actual.has(f)),
      "these now reach a key, or no longer exist — delete them from the list",
    ).toEqual([]);
  });
});
