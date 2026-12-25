import { hasTauri, pickSaveAs, readFileBytes, writeFileBytes } from "../../ipc/commands";
import { t, tPlural } from "../../i18n/t";
import { isAbsoluteReference } from "../../io/transmittal";
import type { CommandDef } from "../types";
import { exportBaseName } from "../../state/documents";

/**
 * §14.6's PACKAGE — the drawing and everything it needs, in one archive.
 *
 * ## ⚠⚠ TWO REFUSALS, AND THEY DO NOT CONTRADICT THE ARCHIVE'S OWN RULE
 *
 * `transmittal.ts` exists to say that **a reference which cannot be found does
 * not fail the archive.** That still stands, and these do not weaken it:
 *
 * | | |
 * |---|---|
 * | a missing xref | **the DRAWING's problem.** Reported, named in the manifest, and the drafter may legitimately want to send it anyway |
 * | ⛔ an unsaved drawing | **the COMMAND'S INPUT being wrong.** PACKAGE archives the file on disk, and there is either nothing there or the wrong version of it |
 *
 * ⚠⚠ **The asymmetry that decides it is about the RECIPIENT.** They can see a
 * missing reference — it is in the manifest, in the archive, in their hands. **A
 * stale drawing they cannot see at all**: the archive is complete, the manifest
 * is correct, and nothing is wrong except that it is not the drawing the sender
 * was looking at. *No way to detect it and no way to ask.* One keystroke on this
 * side against an unrecoverable wrong-version send on the other.
 *
 * ⚠ **An echo after the fact was the alternative and is worse**, for the same
 * reason: a message the sender reads once the zip exists is read by somebody who
 * has already decided to send it.
 */

/**
 * ⚠⚠ **THE FIRST THING IN DRAFT THAT OPENS A REFERENCED FILE FROM DISK.**
 *
 * The importers record what a drawing REFERS to; nothing has ever gone looking
 * for it. So the misses here are real misses rather than a defect in this
 * command — and reporting them is the point.
 *
 * ⚠ Paths in a DWG are written the way the reference application wrote them, which
 * in the real drawings means `..\4000 masonry\4000-001 MASONRY.dwg`. **Draft ships as
 * Tauri on Linux, where a backslash is an ordinary filename character** — so a
 * reference is unopenable until its separators are converted, and `..` segments
 * have to be folded or the path never resolves.
 */
export function resolveAgainst(drawingPath: string, reference: string): string {
  if (isAbsoluteReference(reference)) return reference.replace(/\\/g, "/");
  const dir = drawingPath.replace(/\\/g, "/").replace(/\/[^/]*$/, "");
  const parts = `${dir}/${reference.replace(/\\/g, "/")}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "") continue;
    // ⚠ A `..` that would climb past the root is DROPPED rather than kept: it
    // cannot resolve either way, and a literal ".." left in the path turns a
    // miss into a confusing one.
    if (part === "..") out.pop();
    else out.push(part);
  }
  // ⚠ Concatenated rather than interpolated, and not for style: as one template
  // literal the drafter-facing census read this PATH as prose and the uncounted
  // surface grew by one. A false positive is noise in a number people act on,
  // and naming the root reads better anyway.
  const root = drawingPath.startsWith("/") ? "/" : "";
  return root + out.join("/");
}

export const packageCommand: CommandDef = {
  id: "file.package",
  title: "Package Drawing",
  /**
   * ⚠ `etransmit` is kept as an ALIAS, and this is the REVERSE of the `SPELL`
   * case rather than a repeat of it. There, the conventional name promised a
   * batch dialog Draft does not have. **Here Draft does precisely what the
   * conventional ETRANSMIT does and only the name differs** — so a drafter typing
   * the name they have typed for twenty years gets the right thing, not a surprise.
   */
  aliases: ["package", "etransmit"],

  async run(ctx) {
    /**
     * ⚠⚠ **Refused in a browser, by what is actually missing (W1).** PACKAGE
     * archives the drawing's FILE and the files it references, and in the web
     * build neither exists: the drawing is kept in the browser's own storage
     * (W2 makes it a real `.amdr`), and a reference names a path on some other
     * machine. It used to reach the conversion host's desktop guard and throw
     * the CONVERTER's sentence — true of nothing PACKAGE does.
     *
     * ⚠ FIRST, before "save it first": saving in a browser does not produce the
     * file this needs, and sending a drafter to save only to be refused after is
     * a refusal in two instalments.
     */
    if (!hasTauri()) {
      ctx.refuse(t("package.refuse.browser"));
      return;
    }
    const source = ctx.drawing.filePath;
    if (!source) {
      ctx.refuse(t("package.refuse.notSaved"));
      return;
    }
    if (ctx.drawing.modified) {
      ctx.refuse(t("package.refuse.unsaved"));
      return;
    }

    const path = await pickSaveAs(`${exportBaseName(ctx.drawing)}.zip`, "ZIP", "zip");
    if (!path) return;

    const bytes = await readFileBytes(source);
    const { packageDrawing } = await import("../../io/transmittal");
    const result = await packageDrawing({
      drawing: ctx.drawing,
      title: exportBaseName(ctx.drawing),
      drawingFile: { name: source, bytes },
      read: (reference) => readFileBytes(resolveAgainst(source, reference)),
    });
    await writeFileBytes(path, result.zip);

    /**
     * ⚠⚠ **THE PROBLEM LEADS, and the order is the whole design.** A message
     * opening *"Packaged 6 files"* with the missing one second reads as a
     * success with a footnote — **and the drafter attaches it and sends it.**
     * The count they need is the one that is wrong.
     *
     * ⚠ Both are ECHOES and neither is a refusal: nothing went wrong with
     * PACKAGE. Something is wrong with the DRAWING, and PACKAGE is the thing
     * that found it.
     */
    if (result.missing.length)
      ctx.echo(
        tPlural("package.echo.missing", result.missing.length, {
          count: String(result.missing.length),
        }),
        "error",
      );
    /**
     * ⚠ Kept apart from `missing` because the REPAIRS differ. Missing means go
     * and find the file. Unresolvable means the file **is** here and the path
     * is baked into the drawing — one message for both would send a drafter
     * looking for something already in their hands.
     */
    if (result.unresolvable.length)
      ctx.echo(
        tPlural("package.echo.unresolvable", result.unresolvable.length, {
          count: String(result.unresolvable.length),
        }),
        "error",
      );
    /**
     * ⚠⚠ Counts the entries IN THE ARCHIVE, not the dependencies — the drawing
     * and the manifest are always there, so this is never zero. **Counting
     * dependencies would need a sentence that reads correctly at 0**, which is
     * the `{count}` that looks plural in every test and is wrong exactly once.
     */
    const packaged = result.files.length - result.missing.length + 2;
    ctx.echo(tPlural("package.echo.done", packaged, { count: String(packaged), path }));
  },
};
