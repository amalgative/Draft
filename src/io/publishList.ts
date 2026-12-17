import { z } from "zod";
import { PlotSettingsWire } from "./amdr";
import { isAbsoluteReference } from "./transmittal";
import { plotInkOf, type PlotSettings } from "../ui/common/plotDialogModel";
import { t } from "../i18n/t";

/**
 * PUBLISH's LIST FILE — a named batch of sheets, from one drawing or several,
 * with how they issue (added 2026-10-06).
 *
 * ⚠⚠ **Its own file, not a row inside a drawing**, because a list may hold
 * sheets from SEVERAL drawings (by ruling): no one drawing owns it, and a
 * list stored in drawing A that names drawing B's sheets would be lost the day
 * A is archived. So it is a small JSON document beside the drawings it names,
 * which a drafter can reopen, copy to the next project, or hand to a colleague.
 *
 * ## The format, `.amdpub`, version 1
 *
 * ```json
 * {
 *   "format": "amalgative-draft-publish-list",
 *   "version": 1,
 *   "name": "Permit set",
 *   "entries": [
 *     { "drawing": "A/plans.amdr", "sheetId": "layout:k2", "sheet": "A-101", "enabled": true }
 *   ],
 *   "settings": { "kind": "each" },
 *   "output": { "kind": "pdf", "pdf": "combined", "path": "Permit set.pdf" }
 * }
 * ```
 *
 * - `drawing` — **relative to the list file** whenever the two share at least a
 *   top-level folder, so a project folder moved or copied whole keeps working;
 *   ABSOLUTE otherwise (another drive, a UNC share, `/mnt/…` from `/home/…`),
 *   because a path that climbs to the root and back breaks on the first move.
 * - `sheetId` is the identity; `sheet` is the name as it was when added. A
 *   sheet renamed since is still found by its id, and a sheet whose id has gone
 *   (an export round trip re-mints ids) is found by NAME — never silently
 *   dropped. Neither finding it is REPORTED, in red in the window and as a
 *   skipped row when publishing.
 * - `settings` — `each` (every sheet plots under its OWN resolution, the
 *   default) or `preset`, carrying a COPY of the preset's settings: presets live
 *   in each drawing, and a list naming one by name would mean something
 *   different in every drawing it reached.
 * - `output` — `pdf` (`combined` into one file at `path`, or `perSheet` into
 *   the folder `folder`, each named by its sheet) or `printer` (name, copies,
 *   tray). A PDF path or folder absent means "next to the list file".
 *
 * ⚠ **Paths are ABSOLUTE in memory** and made relative only on the way to disk
 * (`writePublishList`) — so nothing that works on a list has to know where the
 * list file is, and an unsaved list behaves exactly like a saved one.
 */
export const PUBLISH_LIST_EXTENSION = "amdpub";
export const PUBLISH_LIST_FORMAT = "amalgative-draft-publish-list";
export const PUBLISH_LIST_VERSION = 1;

export interface PublishEntry {
  /** ⚠ ABSOLUTE in memory — see the module note. */
  readonly drawing: string;
  readonly sheetId: string;
  /** The sheet's name when it was added: what the window shows if it has gone. */
  readonly sheet: string;
  readonly enabled: boolean;
}

export type PublishSettingsChoice =
  /** Each sheet's own resolution — `sheetPlotSettings`. The default. */
  | { readonly kind: "each" }
  /** One preset for every sheet, carried as a COPY (see the module note). */
  | { readonly kind: "preset"; readonly name: string; readonly settings: PlotSettings };

export type PublishOutput =
  | {
      readonly kind: "pdf";
      readonly pdf: "combined" | "perSheet";
      /** combined: the file. ⚠ ABSOLUTE in memory; absent is next to the list. */
      readonly path?: string;
      /** perSheet: the folder. ⚠ ABSOLUTE in memory; absent is the list's own. */
      readonly folder?: string;
    }
  | {
      readonly kind: "printer";
      readonly printer: string;
      readonly copies: number;
      /** The queue's own `InputSlot` value; absent is the queue's default. */
      readonly tray?: string;
    };

export interface PublishRedlineTarget {
  readonly destination: "planroom" | "huddle";
  readonly serverUrl?: string;
  readonly code: string;
  readonly folder?: string;
  readonly createShare?: boolean;
  readonly fileName?: string;
  readonly mode?: "combined" | "per-sheet";
  readonly redlineRevision?: number;
}

export interface PublishList {
  readonly name: string;
  readonly entries: readonly PublishEntry[];
  readonly settings: PublishSettingsChoice;
  readonly output: PublishOutput;
  readonly redline?: PublishRedlineTarget;
}

export function emptyPublishList(name: string): PublishList {
  return { name, entries: [], settings: { kind: "each" }, output: { kind: "pdf", pdf: "combined" } };
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/** Split a path into its root (`/`, `C:`, `\\server`) and its segments. */
function splitPath(path: string): { root: string; parts: string[] } {
  const p = path.replace(/\\/g, "/");
  let root = "";
  let rest = p;
  const drive = /^([A-Za-z]:)\//.exec(p);
  if (drive) {
    root = drive[1]!.toUpperCase();
    rest = p.slice(drive[0].length);
  } else if (p.startsWith("//")) {
    // A UNC share: the server and share name are the root together.
    const [server = "", share = "", ...more] = p.slice(2).split("/");
    root = `//${server}/${share}`;
    rest = more.join("/");
  } else if (p.startsWith("/")) {
    root = "/";
    rest = p.slice(1);
  }
  const parts: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return { root, parts };
}

const dirParts = (file: string) => {
  const s = splitPath(file);
  return { root: s.root, parts: s.parts.slice(0, -1) };
};

/**
 * `target` written relative to the folder holding `listPath`, or `target`
 * unchanged when no relative path reaches it (a different drive or share).
 *
 * ⚠ Always written with `/`, which every platform Draft runs on reads.
 */
export function relativeToList(listPath: string, target: string): string {
  if (!isAbsoluteReference(target) || !isAbsoluteReference(listPath)) return target;
  const from = dirParts(listPath);
  const to = splitPath(target);
  if (from.root !== to.root) return target.replace(/\\/g, "/");
  let common = 0;
  while (common < from.parts.length && common < to.parts.length && from.parts[common] === to.parts[common]) {
    common++;
  }
  /**
   * ⚠ Nothing in common past the root — `/home/…` and `/mnt/share/…` — stays
   * ABSOLUTE. A path climbing to `/` and back down is relative only in name:
   * it breaks the moment the project is moved, which is what relative is for.
   */
  if (common === 0) return target.replace(/\\/g, "/");
  const up = from.parts.slice(common).map(() => "..");
  return [...up, ...to.parts.slice(common)].join("/") || ".";
}

/** A path read from a list file, made absolute against the list's folder. */
export function resolveFromList(listPath: string, stored: string): string {
  if (isAbsoluteReference(stored)) return stored.replace(/\\/g, "/");
  const dir = dirParts(listPath);
  const joined = splitPath(`/${[...dir.parts, stored.replace(/\\/g, "/")].join("/")}`);
  const body = joined.parts.join("/");
  if (dir.root === "/" || dir.root === "") return `/${body}`;
  return `${dir.root}/${body}`;
}

/** The folder a list file sits in — where an unnamed output goes. */
export function listFolder(listPath: string): string {
  const { root, parts } = dirParts(listPath);
  const body = parts.join("/");
  if (root === "/" || root === "") return `/${body}`;
  return body ? `${root}/${body}` : root;
}

// ---------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------

const EntryRow = z.object({
  drawing: z.string().min(1),
  sheetId: z.string(),
  sheet: z.string(),
  enabled: z.boolean().catch(true),
});

const SettingsRow = z.union([
  z.object({ kind: z.literal("each") }),
  z.object({ kind: z.literal("preset"), name: z.string(), settings: PlotSettingsWire }),
]);

const OutputRow = z.union([
  z.object({
    kind: z.literal("pdf"),
    pdf: z.enum(["combined", "perSheet"]),
    path: z.string().min(1).optional().catch(undefined),
    folder: z.string().min(1).optional().catch(undefined),
  }),
  z.object({
    kind: z.literal("printer"),
    printer: z.string(),
    copies: z.number().int().min(1).catch(1),
    tray: z.string().min(1).optional().catch(undefined),
  }),
]);

const RedlineTargetRow = z.object({
  destination: z.enum(["planroom", "huddle"]),
  serverUrl: z.string().min(1).optional().catch(undefined),
  code: z.string().min(1),
  folder: z.string().optional().catch(undefined),
  createShare: z.boolean().optional().catch(undefined),
  fileName: z.string().min(1).optional().catch(undefined),
  mode: z.enum(["combined", "per-sheet"]).optional().catch(undefined),
  redlineRevision: z.number().int().min(1).optional().catch(undefined),
});

const ListRow = z.object({
  format: z.literal(PUBLISH_LIST_FORMAT),
  version: z.number().int(),
  name: z.string(),
  entries: z.array(EntryRow),
  /**
   * ⚠ A damaged settings or output block falls back to the defaults rather
   * than refusing the list: the SHEETS are the work in a list, and a drafter
   * can re-pick an output in one click but cannot recover forty rows.
   */
  settings: SettingsRow.catch({ kind: "each" }),
  output: OutputRow.catch({ kind: "pdf", pdf: "combined" }),
  redline: RedlineTargetRow.optional().catch(undefined),
});

/**
 * A list that cannot be used, and the ONE sentence that says so.
 *
 * ⛔ **Its message is the whole refusal — a catalogue sentence naming the file
 * once — and a caller shows it as it is** (DRIVE nd1). The window wrapped it in
 * *"Could not read the list {path}: …"*, so a drafter read the path twice and
 * then the validator's own words: *"format: Invalid literal value, expected
 * "amalgative-draft-publish-list""*. What the parser or the schema said goes to
 * the console, where a report can still name the fault.
 */
export class PublishListError extends Error {}

/** Not a list: the drafter's sentence, and the raw reason for the console. */
function notAList(listPath: string, detail: unknown): PublishListError {
  console.warn(`publish list ${listPath}:`, detail);
  return new PublishListError(t("publish.refuse.notAList", { path: listPath }));
}

/** Read a list file's text. `listPath` is where it was read FROM. */
export function readPublishList(text: string, listPath: string): PublishList {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw notAList(listPath, err);
  }
  const head = raw as { format?: unknown; version?: unknown } | null;
  if (head && typeof head === "object" && head.format === PUBLISH_LIST_FORMAT) {
    if (typeof head.version === "number" && head.version > PUBLISH_LIST_VERSION) {
      throw new PublishListError(
        t("publish.refuse.newerList", { path: listPath, saved: head.version, supported: PUBLISH_LIST_VERSION }),
      );
    }
  }
  const parsed = ListRow.safeParse(raw);
  if (!parsed.success) throw notAList(listPath, parsed.error.issues);
  const row = parsed.data;
  const output: PublishOutput =
    row.output.kind === "pdf"
      ? {
          kind: "pdf",
          pdf: row.output.pdf,
          ...(row.output.path ? { path: resolveFromList(listPath, row.output.path) } : {}),
          ...(row.output.folder ? { folder: resolveFromList(listPath, row.output.folder) } : {}),
        }
      : {
          kind: "printer",
          printer: row.output.printer,
          copies: row.output.copies,
          ...(row.output.tray ? { tray: row.output.tray } : {}),
        };
  return {
    name: row.name,
    entries: row.entries.map((e) => ({ ...e, drawing: resolveFromList(listPath, e.drawing) })),
    settings: row.settings.kind === "preset" ? (row.settings as PublishSettingsChoice) : { kind: "each" },
    output,
    ...(row.redline ? { redline: row.redline } : {}),
  };
}

/** The text of a list file written to `listPath`. */
export function writePublishList(list: PublishList, listPath: string): string {
  const out = list.output;
  const output =
    out.kind === "pdf"
      ? {
          kind: "pdf",
          pdf: out.pdf,
          ...(out.path ? { path: relativeToList(listPath, out.path) } : {}),
          ...(out.folder ? { folder: relativeToList(listPath, out.folder) } : {}),
        }
      : { kind: "printer", printer: out.printer, copies: out.copies, ...(out.tray ? { tray: out.tray } : {}) };
  const settings =
    list.settings.kind === "preset"
      ? {
          kind: "preset",
          name: list.settings.name,
          // ⚠ `monochrome` derived from the ink, as `.amdr` writes a setup: a
          // reader that knows only the old field still plots without colour.
          settings: { ...list.settings.settings, monochrome: plotInkOf(list.settings.settings) !== "color" },
        }
      : { kind: "each" };
  const body = JSON.stringify(
    {
      format: PUBLISH_LIST_FORMAT,
      version: PUBLISH_LIST_VERSION,
      name: list.name,
      entries: list.entries.map((e) => ({
        drawing: relativeToList(listPath, e.drawing),
        sheetId: e.sheetId,
        sheet: e.sheet,
        enabled: e.enabled,
      })),
      settings,
      output,
      ...(list.redline && list.redline.code.trim() ? { redline: list.redline } : {}),
    },
    null,
    2,
  );
  return body + "\n";
}

// ---------------------------------------------------------------------------
// Editing — pure, so the window and its tests share one implementation
// ---------------------------------------------------------------------------

/** Same drawing and same sheet: the row a second add would duplicate. */
const sameEntry = (a: PublishEntry, b: { drawing: string; sheetId: string }) =>
  a.drawing === b.drawing && a.sheetId === b.sheetId;

/**
 * Add sheets at the end, skipping any already listed.
 *
 * ⚠ A sheet listed twice is a sheet plotted twice; a drafter who wants that
 * can still reorder, but an "Add all" pressed a second time should not double
 * the stack.
 */
export function addEntries(
  list: PublishList,
  drawing: string,
  sheets: readonly { id: string; name: string }[],
): PublishList {
  const added = sheets
    .filter((s) => !list.entries.some((e) => sameEntry(e, { drawing, sheetId: s.id })))
    .map((s) => ({ drawing, sheetId: s.id, sheet: s.name, enabled: true }));
  return added.length ? { ...list, entries: [...list.entries, ...added] } : list;
}

export function removeEntry(list: PublishList, index: number): PublishList {
  if (index < 0 || index >= list.entries.length) return list;
  return { ...list, entries: list.entries.filter((_, i) => i !== index) };
}

/** Move one row up (-1) or down (+1); a move off either end does nothing. */
export function moveEntry(list: PublishList, index: number, step: -1 | 1): PublishList {
  const to = index + step;
  if (index < 0 || index >= list.entries.length || to < 0 || to >= list.entries.length) return list;
  const entries = [...list.entries];
  [entries[index], entries[to]] = [entries[to]!, entries[index]!];
  return { ...list, entries };
}

export function setEntryEnabled(list: PublishList, index: number, enabled: boolean): PublishList {
  if (index < 0 || index >= list.entries.length || list.entries[index]!.enabled === enabled) return list;
  return { ...list, entries: list.entries.map((e, i) => (i === index ? { ...e, enabled } : e)) };
}

/**
 * The file name a per-sheet PDF gets — the SHEET's name, and the drawing's
 * before it only when two sheets in the batch share a name (decided: named by
 * sheet).
 *
 * ⚠ Characters no filesystem Draft runs on accepts in a name are replaced, and
 * a name still taken gets ` (2)`, ` (3)`: two sheets silently writing one file
 * would issue one of them and lose the other without a word.
 */
/**
 * A name made safe to be a FILE name: characters no filesystem Draft runs on
 * accepts are replaced, and an empty result takes `fallback`.
 *
 * ⚠ ONE cleaner for every file PUBLISH names — the combined PDF, the per-sheet
 * PDFs, the print job's staging file — so two of them cannot disagree about
 * what a sheet called `A/B` is written as.
 */
export function safeFileName(name: string, fallback: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || fallback;
}

export function perSheetFileNames(
  sheets: readonly { drawingName: string; sheetName: string }[],
): string[] {
  const clean = (s: string) => safeFileName(s, "Sheet");
  const counts = new Map<string, number>();
  for (const s of sheets) {
    const k = clean(s.sheetName).toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const taken = new Set<string>();
  return sheets.map((s) => {
    const sheet = clean(s.sheetName);
    const base = (counts.get(sheet.toLowerCase()) ?? 0) > 1 ? `${clean(s.drawingName)}-${sheet}` : sheet;
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    return `${name}.pdf`;
  });
}
