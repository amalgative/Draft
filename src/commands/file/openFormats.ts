/**
 * **The extensions OPEN has a door for — ONE list, read by BOTH sides.**
 *
 * ⛔⛔ **This defect has now shipped three times, and each fix repaired an
 * instance rather than the shape.** A drafter who picked `basement.dxf`, then
 * `basement.dwg`, then `Amalagtive_template.dwt` reached `amdrRead` and was told
 * **`file is not a database`** — SQLite's words, through a `String(err)`, inside
 * a translated frame. In a French build: *"Impossible de lire … : file is not a
 * database"*.
 *
 * ⚠⚠ **Every time, Draft could already read the file.** Not unbuilt and not
 * refused: a working reader behind a route that did not go there. And every
 * time, the repair was two edits in two files that nothing held together —
 * a predicate in `fileCommands.ts` saying *what OPEN routes*, and a filter row
 * in `ipc/commands.ts` saying *what the chooser offers*. Miss the second and the
 * drafter must go looking for "All files", **which is the one route that
 * produced the defect**; miss the first and they get SQLite.
 *
 * `openRefusesAsImportOnly` was written to catch the remainder by DERIVING from
 * `IMPORT_FORMATS`, and it caught `.3dm`, `.svg` and `.step`. It could not catch
 * `.dwt`, because a `.dwt` is on no list at all — **a rule derived from one
 * inventory is blind to what no inventory mentions.** So this is the inventory,
 * and `openFormats.test.ts` asserts both sides read it.
 *
 * ⚠ **A leaf on purpose: it imports NOTHING.** `ipc/commands.ts` and
 * `commands/file/fileCommands.ts` both depend on it, and the file layer already
 * depends on the IPC layer — so anything with an import here would close a
 * cycle. Extensions are lower case and bare, as the choosers want them.
 */
export const OPEN_EXTENSIONS = ["amdr", "amsys", "ambd"] as const;

/**
 * **The chooser row that names each door — as a catalogue KEY.**
 *
 * ⚠ A `Record` over `OpenDoor`, so a format added to `OPEN_EXTENSIONS` with no
 * row label is a compile error rather than a row reading "AMSYS". Keys rather
 * than sentences because this file imports nothing; `ipc/commands.ts` resolves
 * them.
 */
export const OPEN_FORMAT_LABEL_KEYS = {
  amdr: "fileDialog.format.amdr",
  amsys: "fileDialog.format.amsys",
  ambd: "fileDialog.format.ambd",
} as const satisfies Record<(typeof OPEN_EXTENSIONS)[number], string>;

/**
 * ⛔⛔ **The `.amsys` SYSTEM DEFINITION's extension — OPEN takes it, a live
 * reference must NOT** (*System Definition Spec* §2.1 and §10).
 *
 * §10: *"Place a `.amsys` into an `.amdr` with a live link"* is PROHIBITED —
 * *"Live placement is Build's"*. An XREF is a live link: it re-reads the file on
 * every open. So the XREF chooser offers `REFERENCE_EXTENSIONS`, not
 * `OPEN_EXTENSIONS`, and the attach refuses a typed `.amsys` path by name.
 *
 * ⚠ The same string as `engine/system/systemDefinition.ts`'s `SYSTEM_EXTENSION`,
 * written out because this file imports nothing; `openFormats.test.ts` holds the
 * two together.
 */
export const SYSTEM_DOOR = "amsys" as const;
export const BIM_DOOR = "ambd" as const;

export function isBimPath(path: string): boolean {
  return pathExtension(path) === BIM_DOOR;
}

/** External drawing/model formats that XREF can attach or overlay alongside `.amdr`. */
export const XREF_IMPORT_FORMATS: readonly {
  readonly label: string;
  readonly extensions: readonly string[];
}[] = [
  { label: "DWG", extensions: ["dwg"] },
  { label: "DXF", extensions: ["dxf"] },
  { label: "3DM", extensions: ["3dm"] },
  { label: "AI", extensions: ["ai"] },
  { label: "SVG", extensions: ["svg"] },
  { label: "IFC", extensions: ["ifc"] },
  { label: "STEP", extensions: ["step", "stp"] },
  { label: "STL", extensions: ["stl"] },
  { label: "OBJ", extensions: ["obj"] },
  { label: "PLY", extensions: ["ply"] },
  { label: "GLTF", extensions: ["glb", "gltf"] },
  { label: "USD", extensions: ["usd", "usda", "usdc", "usdz"] },
  { label: "FBX", extensions: ["fbx"] },
  { label: "DWF", extensions: ["dwf", "dwfx"] },
  { label: "IGES", extensions: ["igs", "iges"] },
  { label: "3MF", extensions: ["3mf"] },
];

export const XREF_IMPORT_EXTENSIONS = [
  "dwg",
  "dxf",
  "3dm",
  "ai",
  "svg",
  "ifc",
  "step",
  "stp",
  "stl",
  "obj",
  "ply",
  "glb",
  "gltf",
  "usd",
  "usda",
  "usdc",
  "usdz",
  "fbx",
  "dwf",
  "dwfx",
  "igs",
  "iges",
  "3mf",
] as const;

/** What a live reference (XREF) may name: a drawing or supported CAD/vector file, never a system definition. */
export const REFERENCE_EXTENSIONS = ["amdr", ...XREF_IMPORT_EXTENSIONS] as const;

/** True when `path` uses one of the non-`.amdr` drawing/model extensions imported via `importFormats`. */
export function isExternalXrefPath(path: string): boolean {
  const ext = pathExtension(path);
  return (XREF_IMPORT_EXTENSIONS as readonly string[]).includes(ext);
}

/** Does this path name a `.amsys` system definition, by its extension? */
export function isSystemPath(path: string): boolean {
  return pathExtension(path) === SYSTEM_DOOR;
}

/**
 * **The extensions NEW FROM TEMPLATE has a door for — the ruling of 2026-09-09.**
 *
 * ⚠⚠ **A template is neither of the other two things, and that is why it is its
 * own list.** OPEN takes a drawing and makes it the document; IMPORT takes a
 * foreign file into a new tab of its own, and IMPORT INTO DRAWING merges it into
 * the document you already have (2026-10-03). **Starting from
 * a template does neither** — it makes a NEW drawing that happens to begin with
 * somebody else's layers, and adopts no path, so the first SAVE asks.
 *
 * ⛔⛔ **Routing these through IMPORT would be the 2026-09-08 data loss wearing a
 * different hat.** IMPORT then merged into the CURRENT drawing (IMPORT INTO
 * DRAWING still does), so an office template
 * would pour its layers into whatever was open instead of starting a sheet — and
 * the `.amdt` overwrite hazard, where SAVE replaced the template with the
 * drafter's work, comes back by another door.
 *
 * ⚠ `dwt` is here because a `.dwt` IS a DWG with a different name on it, and
 * the reference application means the same thing by it. `amdt` is Draft's own.
 */
export const TEMPLATE_EXTENSIONS = ["amdt", "dwt"] as const;

/** Does NEW FROM TEMPLATE have a door for this extension? */
export function isTemplateExtension(ext: string): boolean {
  return (TEMPLATE_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

/**
 * **Which of OPEN's doors a file goes through — a NAME, resolved once.**
 *
 * ⚠⚠ **This exists so the compiler can hold the three halves together.** It is
 * exactly `OPEN_EXTENSIONS`, so adding a format to that list makes OPEN's
 * `switch` non-exhaustive and `tsc` refuses the build until a door is written
 * for it. **The chooser filter, the import-only refusal and the routing then
 * cannot fall out of step, because two of the three are derived and the third is
 * checked.** Every previous instance of this defect was those halves drifting.
 */
export type OpenDoor = (typeof OPEN_EXTENSIONS)[number];

/**
 * **What OPEN does with a path — the ruling of 2026-09-09: it opens `.amdr`.**
 *
 * ⚠⚠ **THREE ANSWERS, AS A CLOSED UNION, because a fourth must be a compile
 * error.** OPEN previously had five DOORS and routed a `.dxf`, a `.dwg`, a
 * `.dwt` and a `.amdt` itself. Each of those arrived as a repair to a drafter
 * meeting SQLite's `file is not a database`, and the last one — Draft's own
 * template opening as a drawing and BECOMING THE SAVE TARGET — was data loss.
 *
 * ⚠ The ruling replaces four doors with two REFUSALS that name the command that
 * does the job. **The capability is not lost, it moves**: `IMPORT` already reads
 * every foreign format and byte-sniffs the ones whose name lies (its own note is
 * about a DXF called `.bak`), and `NEW FROM TEMPLATE` already starts a drawing
 * from a template without adopting its path.
 *
 * ⚠⚠ **A refusal that names the right command is the whole point.** The defect
 * this replaces was never that OPEN could not read the file — Draft could read
 * all of them — it was that the drafter was told nothing they could act on.
 */
export type OpenVerdict =
  /** Draft's own drawing. Opened, and the file becomes the save target. */
  | { kind: "open" }
  /**
   * **A DRAWING in somebody else's format: converted into a NEW, unsaved one**
   * (the ruling of 2026-09-09, revising one made the same morning).
   *
   * ⛔⛔ **OPEN refused these for one day and it made the commonest task in the
   * program three steps.** *"Look at the DWG the engineer sent"* became: start a
   * drawing, answer its dialog, run IMPORT — and what you got was somebody
   * else's drawing merged into a blank one, not named for the file.
   *
   * ⚠⚠ **The refusal was not buying what it was sold for.** The two defects
   * behind it were the `.amdt` overwrite and the false close prompt, and
   * NEITHER came from OPEN reading a foreign format: the first came from
   * ADOPTING THE PATH, which `ownsPath` prevents on its own, and the second from
   * doors forgetting `markSaved()`. *A remedy aimed at the wrong cause costs the
   * feature and leaves the fault.*
   *
   * ⚠ So the door is back with both causes designed out: `filePath` stays NULL,
   * so SAVE asks where to put an `.amdr` and can never write Draft's bytes under
   * somebody's `.dwg`; and the drawing is marked saved, so CLOSE does not ask to
   * discard changes nobody made.
   */
  | { kind: "convert"; label: string }
  /**
   * A foreign format that is CONTENT rather than a drawing. `label` names it.
   *
   * ⚠⚠ **The line is whether the file is a DOCUMENT or a payload.** A `.dwg` or
   * `.dxf` carries layers, sheets, blocks and a title block — it IS a drawing,
   * and opening it is what a drafter means. A `.svg`, `.step` or `.3dm` carries
   * geometry with no drawing around it, so *merge it into the one you have* is
   * the honest description and IMPORT is the honest command.
   */
  | { kind: "import"; label: string }
  /** `.amdt` or `.dwt` — a NEW drawing, not this one. */
  | { kind: "template" };

/**
 * **The drawing formats OPEN converts** — read by `verdictFor` and by the OPEN
 * chooser's filter rows, which is the pairing this file exists to hold together.
 */
/**
 * ⛔⛔ **EMPTY, and that is the ruling standing rather than a gap.**
 *
 * DWG and DXF should not be options in OPEN, only in IMPORT
 * (2026-09-09) — the same ruling as that morning, which **I argued against
 * and should not have.** My objection was that opening a DWG became three
 * steps: NEW, answer its dialog, then IMPORT. **That cost was never inherent —
 * it was §11.9's gate**, which let only `file.new`, `file.open` and
 * `file.template` run with nothing open. IMPORT runs there now and makes the
 * drawing itself, so a foreign file is ONE command from the start screen.
 *
 * ⚠ The list stays, holding nothing, rather than being deleted with the branch:
 * `verdictFor` and the OPEN chooser both read it, and if a format ever does
 * become openable-by-conversion the two halves must move together. That pairing
 * is what this file exists for.
 */
export const CONVERT_EXTENSIONS = [] as const as readonly string[];

/** Does OPEN convert this extension into a new drawing? */
export function convertsOnOpen(ext: string): boolean {
  return (CONVERT_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

/**
 * Does OPEN have a door for this extension?
 *
 * ⚠ Takes a bare extension, not a path, because both callers already have one —
 * and a second path-splitting rule is a second place for `.DWG` to be missed.
 */
export function opensDirectly(ext: string): boolean {
  return (OPEN_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

/**
 * **A path's extension, lower case, or `""` — ONE parser for the command layer.**
 *
 * ⛔⛔ **There were FOUR, and they disagreed.** `sniff.extensionFormat` uses an
 * anchored regex and is right; `openRefusesAsImportOnly`, `IMPORT` and `SAVE AS`
 * each wrote their own `lastIndexOf(".")`. Measured on 2026-09-08:
 *
 * | path | sniff | the other three |
 * |---|---|---|
 * | `/home/me/noextension` | `null` | **the whole path** |
 * | `/home/me/v1.2/plan` | `null` | **`"2/plan"`** |
 *
 * `lastIndexOf` finds a dot in a DIRECTORY name, and finds nothing at all as
 * index `-1` — which `slice(0)` turns into the entire string. IMPORT printed
 * that where a format name belongs: *"no importer for
 * /home/me/Dev/drawing"*.
 *
 * ⚠ **The regex is `sniff`'s, deliberately identical** — anchored to the end, so
 * a directory's dot cannot reach it, and `[A-Za-z0-9]+` so a path ending in a
 * dot yields `""` rather than an empty "extension" that compares equal to
 * nothing. Two producers of one string is the shape; this is the one producer.
 *
 * ⚠ `ui/common/fileDialogModel.ts` keeps its own `extensionOf`, and should: it
 * takes a LEAF NAME rather than a path, and `ui/common` may import nothing
 * outside itself.
 */
export function pathExtension(path: string): string {
  return /\.([A-Za-z0-9]+)\s*$/.exec(path)?.[1]?.toLowerCase() ?? "";
}
