import type { Drawing } from "../engine/scene/drawing";
import { drawingDependencies, type Dependency } from "../engine/scene/dependencies";
import { zipStore, type ZipEntry } from "./zipStore";
import { t } from "../i18n/t";
import { failureText } from "../failureText";

/**
 * §13.4's ETRANSMIT, package half — `dependencies.ts` says what a drawing needs,
 * `zipStore.ts` writes an archive, and this is what puts the two together.
 *
 * ## ⛔⛔ A REFERENCE THAT CANNOT BE FOUND DOES NOT FAIL THE ARCHIVE
 *
 * **The archive contains the drawing and SAYS which dependencies are missing.**
 * The alternative — refusing to package until every reference resolves — fails
 * exactly the drafter who most needs the command: the one whose drawing is
 * already broken and who is trying to send it to somebody who can look at it.
 * A package with four of five files and a note naming the fifth is useful. A
 * dialog saying *"could not create transmittal"* is not.
 *
 * ## ⚠⚠ THE REPORT GOES INSIDE THE ARCHIVE, BECAUSE THE READER IS THE RECIPIENT
 *
 * A report on the sender's screen is read by the one person who already knows.
 * **The person who needs it is at the other end of an email**, opening a ZIP
 * with no access to our UI, our locale, or us. So the manifest is a file in the
 * archive — and it is plain ASCII English rather than a catalogue string,
 * because the recipient's locale is not the sender's and we do not know it.
 *
 * ## ⚠⚠ AND PACKAGING CANNOT FIX A PATH BAKED INTO THE FILE
 *
 * Two of `6200-004`'s five references are absolute:
 *
 * ```
 * P:\fenwick\architecture\A200-PLAN-FENWICK.dwg
 * P:\fenwick\architecture\07 shops\3500 rammed earth\3500-001 RE.dwg
 * ```
 *
 * ⚠⚠ **Those fail on the recipient's machine EVEN WHEN THE FILE IS IN THE
 * ARCHIVE**, mapped drive and all — so `packaged` and `missing` are not the
 * whole truth and a third state is reported. Fixing it would mean rewriting the
 * reference inside the drawing, and **`src/io/` is entirely import: there is no
 * DWG writer in this repository.** So the honest move is to name it, which is
 * why the state exists rather than being folded into "packaged".
 */

/** What became of one dependency. */
export type PackedStatus =
  /** In the archive, and the recipient's copy will find it. */
  | "packaged"
  /**
   * ⚠⚠ In the archive, and the reference will STILL fail — an absolute path,
   * which no amount of packaging can redirect.
   */
  | "packagedButUnresolvable"
  /** Not in the archive. Named, never fatal. */
  | "missing";

export interface PackedFile {
  path: string;
  kind: Dependency["kind"];
  status: PackedStatus;
  /** The name it was given inside the archive, when it got in. */
  name?: string;
  /** Why it is missing or unresolvable, in words a recipient can act on. */
  problem?: string;
  uses: number;
}

export interface Transmittal {
  zip: Uint8Array;
  files: PackedFile[];
  /** The ones a recipient will not have. */
  missing: PackedFile[];
  /** ⚠ Packaged, but the reference inside the drawing still points elsewhere. */
  unresolvable: PackedFile[];
}

/** Bytes for a path, or a rejection. ⚠ Injected, so the suite needs no disk. */
export type ReadFile = (path: string) => Promise<Uint8Array>;

/**
 * ⚠⚠ An ABSOLUTE reference — a drive letter, a UNC share, or a POSIX root.
 * All three name a location on the sender's machine rather than a position
 * relative to the drawing, and all three travel badly.
 */
export const isAbsoluteReference = (path: string): boolean =>
  /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\") || path.startsWith("/");

/** The last segment of a path written with either separator. */
const baseName = (path: string): string =>
  path.split(/[\\/]/).filter(Boolean).pop() ?? "file";

/**
 * `base.dwg` again becomes `base (2).dwg`, and the name is claimed.
 *
 * ⛔⛔ **EXTRACTED so the MANIFEST gets the same rule.** Two xrefs of one name
 * from different folders were disambiguated here and `TRANSMITTAL.txt` was
 * appended afterwards **without consulting `taken`** — so a dependency
 * legitimately called `TRANSMITTAL.txt` collided with the manifest and
 * `zipStore` threw, in English, in every language.
 *
 * ⚠⚠ **Unreachable through the app today** — a `.txt` is neither a drawing nor
 * a valid underlay, so nothing can currently arrive with that name. *It stops
 * being unreachable the day somebody adds a dependency kind*, and that person
 * will not be reading a note about it. **Unreachable-in-the-app is not
 * untestable**: a case below hands it one directly, which is what makes this a
 * tested one-line guard rather than defensive code nothing exercises.
 */
const unique = (want: string, taken: Set<string>): string => {
  const dot = want.lastIndexOf(".");
  const stem = dot > 0 ? want.slice(0, dot) : want;
  const ext = dot > 0 ? want.slice(dot) : "";
  let name = want;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`;
  taken.add(name.toLowerCase());
  return name;
};

/**
 * Package a drawing and everything it needs.
 *
 * ⚠⚠ **FLAT: every file lands at the archive root**, and the reason is not
 * convenience. A relative reference like `..\4000 masonry\M.dwg` cannot be
 * expressed as a ZIP entry at all — a leading `..` is what makes an archive
 * dangerous, and extractors refuse it. So the choice is flat or nothing, and
 * the consequence (the recipient's drawing still looks for the old path) is
 * **reported rather than hidden**, alongside the absolute ones it resembles.
 */
export async function packageDrawing(opts: {
  drawing: Drawing;
  /**
   * What the manifest calls the drawing — the name the drafter SEES
   * (`documentLabel`), which only the shell knows.
   *
   * ⛔ **Required, and it was `drawing.name`**: the stored `DrawingN` a document
   * was made as, which no SAVE AS changes, so a drawing saved as `inch.amdr`
   * was sent as *"Transmittal for: Drawing2"* (ruled 2026-10-21). Required so
   * no caller can fall back to it by forgetting.
   */
  title: string;
  /** The drawing file itself, already produced by whoever knows its format. */
  drawingFile: { name: string; bytes: Uint8Array };
  read: ReadFile;
  at?: Date;
}): Promise<Transmittal> {
  const { drawing, title, drawingFile, read, at } = opts;
  const files: PackedFile[] = [];
  const entries: ZipEntry[] = [{ name: baseName(drawingFile.name), bytes: drawingFile.bytes }];
  const taken = new Set<string>([entries[0].name.toLowerCase()]);

  for (const dep of drawingDependencies(drawing)) {
    let bytes: Uint8Array | null = null;
    let problem = dep.problem;
    try {
      bytes = await read(dep.path);
    } catch (e) {
      // ⛔ NOT rethrown. A file that cannot be read is a line in the manifest.
      problem ??= failureText(e);
    }
    if (!bytes) {
      files.push({
        path: dep.path,
        kind: dep.kind,
        status: "missing",
        problem: problem ?? "not found",
        uses: dep.uses,
      });
      continue;
    }

    /**
     * ⚠ Two references with one basename — `site\plan.dwg` and `old\plan.dwg` —
     * would be one archive entry, and `zipStore` refuses duplicates rather than
     * letting one silently replace the other. So they are disambiguated here,
     * where the original path is still in hand to put in the manifest.
     */
    const name = unique(baseName(dep.path), taken);
    entries.push({ name, bytes });

    const absolute = isAbsoluteReference(dep.path);
    files.push({
      path: dep.path,
      kind: dep.kind,
      status: absolute ? "packagedButUnresolvable" : "packaged",
      name,
      uses: dep.uses,
      ...(absolute
        ? { problem: "absolute path - the drawing will look for it on the sender's machine" }
        : {}),
    });
  }

  const missing = files.filter((f) => f.status === "missing");
  const unresolvable = files.filter((f) => f.status === "packagedButUnresolvable");
  entries.push({
    // ⚠ Through the same claim as every other entry — see `unique`.
    name: unique("TRANSMITTAL.txt", taken),
    bytes: new TextEncoder().encode(
      manifest(title, entries[0].name, files, missing, unresolvable),
    ),
  });

  return { zip: zipStore(entries, at), files, missing, unresolvable };
}

/**
 * ⚠⚠ **KEYED, THOUGH THE READER IS THE RECIPIENT AND NOT THE DRAFTER.**
 *
 * This was hardcoded ASCII English first, on the reasoning that we cannot know
 * the recipient's locale. **That was overruled, and the correction is worth
 * keeping: AUDIENCE and LANGUAGE are different axes, and hardcoded English is
 * not neutral — it is English.** An exemption reads as a decision not to
 * translate; it is really a decision to translate into English and stop.
 *
 * ⚠ **The sender's locale is the only one anything knows** — it is what
 * other CAD programs' own eTransmit reports render in, and it is the only arrangement
 * that gives a French drafter any way to hand a French colleague something they
 * can read. Hardcoding does not solve the mixed case; it picks a side of it.
 *
 * ## ⚠⚠ THE WRITER WRAPS, AND THE CATALOGUE HOLDS WHOLE PARAGRAPHS
 *
 * **A translated paragraph does not break where the English one does.** So the
 * keys are paragraphs and the line breaks are made here — the four lines the
 * flat-path explanation used to occupy were layout, not meaning.
 *
 * ⚠ The leading spaces are layout too, and they stay here for the same reason.
 */
const WIDTH = 72;

/** Break a paragraph to `WIDTH`, prefixing every line with `indent`. */
export function wrap(text: string, indent = ""): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    // ⚠ A word longer than the width goes on its own line rather than being
    // split: these paragraphs contain paths, and a broken path is unsearchable.
    if (line && (line + " " + word).length + indent.length > WIDTH) {
      out.push(indent + line);
      line = word;
    } else line = line ? line + " " + word : word;
  }
  if (line) out.push(indent + line);
  return out;
}

function manifest(
  title: string,
  drawingName: string,
  files: readonly PackedFile[],
  missing: readonly PackedFile[],
  unresolvable: readonly PackedFile[],
): string {
  /**
   * ⚠ These two labels are NOT keyed yet, and the omission is deliberate rather
   * than forgotten — the catalogue is another session's to write and nine keys
   * were parked, not eleven. **Flagged rather than quietly left in English**,
   * because "translate most of it" is the failure this whole change corrected.
   */
  const L = [t("transmittal.manifest.title", { title }), `Drawing: ${drawingName}`, ""];
  L.push(...wrap(t("etransmit.manifest.stored")), "");
  L.push(...wrap(t("etransmit.manifest.flatPaths")), "");

  const packaged = files.filter((f) => f.status !== "missing");
  L.push(t("etransmit.manifest.included", { count: String(packaged.length) }));
  if (!packaged.length) L.push(`  ${t("etransmit.manifest.noneNeeded")}`);
  for (const f of packaged) L.push(`  ${f.name}   <- ${f.kind}  ${f.path}`);
  L.push("");

  if (unresolvable.length) {
    L.push(t("etransmit.manifest.unresolvable", { count: String(unresolvable.length) }));
    L.push(...wrap(t("etransmit.manifest.unresolvableWhy"), "  "));
    for (const f of unresolvable) L.push(`  ${f.path}`);
    L.push("");
  }

  if (missing.length) {
    L.push(t("etransmit.manifest.missing", { count: String(missing.length) }));
    L.push(...wrap(t("etransmit.manifest.missingWhy"), "  "));
    for (const f of missing) L.push(`  ${f.path}   (${f.kind}) ${f.problem ?? ""}`.trimEnd());
    L.push("");
  } else {
    L.push(...wrap(t("etransmit.manifest.nothingMissing")), "");
  }
  return L.join("\n");
}
