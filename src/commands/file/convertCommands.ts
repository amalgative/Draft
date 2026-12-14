import { convertHost, pickImportFile } from "../../io/convert/host";
import { importFormatFor } from "./importFormats";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * DWGIN and IDENTIFY (spec.md §13.2, plan.md A10).
 *
 * **DWGIN converts and merges; IDENTIFY only tells you what you have.** Two
 * commands rather than one, because they answer different questions and the second
 * is the whole reason the native probes exist. A drafter handed a `.rvt` cannot
 * import it and never will without a licence — but "this is a 2024-format BIM
 * model, worksharing enabled, saved from Tower.rvt" is genuinely useful, and it is
 * reachable without any converter installed at all.
 *
 * **The report is echoed line by line**, per §13.2's rule: an extension
 * disagreement, the file's version, what the converter said, and every loss, each
 * on its own line. `dxfCommands.ts` already works this way and the reason is the
 * same — a summary invites skimming.
 */

/** Echo a conversion report, errors as errors. */
function echoReport(ctx: Parameters<CommandDef["run"]>[0], lines: string[], ok: boolean): void {
  for (const line of lines) {
    // On a FAILED conversion every line is part of the explanation, so all of it
    // reads as an error. On a successful one the lines are context — the version,
    // which converter ran — and colouring those red would teach the drafter that a
    // working import looks like a problem.
    ctx.echo(line, ok ? "info" : "error");
  }
}

export const dwgInCommand: CommandDef = {
  id: "file.dwgin",
  title: "DWG Import",
  aliases: ["dwgin", "dwgimport"],

  /**
   * ⚠ The converter route is `importFormats.ts`'s now; the command remains
   * because §11.1 asks that an action be reachable by TYPING. Both routes run
   * the same function, so what a DWG import does and reports cannot drift.
   */
  async run(ctx) {
    const path = await pickImportFile();
    if (!path) return;
    const format = importFormatFor("dwg");
    if (format) await format.importFrom(ctx, path);
  },
};

export const identifyCommand: CommandDef = {
  id: "file.identify",
  title: "Identify File",
  aliases: ["identify", "fileinfo"],

  async run(ctx) {
    // ⚠ No browser refusal (W1): IDENTIFY reads BYTES and runs Draft's own
    // probes, none of which need the desktop. It was refused wholesale because
    // its host threw on the read, not because anything here is desktop-only.
    const path = await pickImportFile();
    if (!path) return;
    await describeFile(ctx, path);
  },
};

/**
 * Describe a file a drafter already chose.
 *
 * ⚠ **Extracted so IMPORT does not ask for the file TWICE.** Its fallback for an
 * unreadable extension used to delegate to `IDENTIFY`, which opened its own
 * chooser — so picking a `.rvt`, being told there is no importer, and then being
 * asked to find it again. The drafter had already answered that question.
 *
 * ⚠ The SAME router as the import, deliberately — including the converter probe.
 * A separate read-only path would be a second implementation of the sniffing and
 * would eventually disagree with the importer about what a file IS, which is the
 * worst possible thing for a diagnostic to do.
 */
export async function describeFile(
  ctx: Parameters<CommandDef["run"]>[0],
  path: string,
): Promise<void> {
  const { convertToDxf } = await import("../../io/convert/convert");
  const outcome = await convertToDxf(path, convertHost());
  // ⚠⚠ **The reader of what `io/convert` produces, and it lives OUTSIDE that
  // directory** — the third time in two slices that the readers of a migrated
  // table were not all in it. `label` and `evidence` are both translated now,
  // and this frame was composing them with an ENGLISH colon: French puts a
  // space before `:`, and punctuation belongs to the LANGUAGE (rule 2 in
  // `t.ts`). One key rather than a template is what lets it move.
  ctx.echo(
    t("convert.identify.line", {
      name: path.split("/").pop() ?? path,
      format: outcome.sniffed.label,
      evidence: outcome.sniffed.evidence,
    }),
  );
  echoReport(ctx, outcome.report, true);
  if (outcome.ok) {
    // ⚠ IMPORT and DWGIN are TYPED command names and stay canonical, so they
    // are substituted rather than written into the sentence.
    ctx.echo(t("convert.identify.importable", { import: "IMPORT", dwgin: "DWGIN" }));
  }
}
