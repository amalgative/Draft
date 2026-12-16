import { auditDrawing } from "../../engine/scene/auditDrawing";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

const MAX_LISTED_FINDINGS = 20;

/**
 * AUDIT — inspect and optionally repair drawing integrity errors.
 */
export const auditCommand: CommandDef = {
  id: "file.audit",
  title: "Audit",
  aliases: ["audit"],

  async run(ctx) {
    const ans = await ctx.getValue({
      prompt: t("audit.prompt.fixErrors"),
      keywords: ["Yes", "No"],
    });
    if (ans.kind === "cancelled") return;

    const repair =
      ans.kind === "keyword"
        ? ans.keyword === "Yes"
        : String(ans.value).toLowerCase().startsWith("y");

    const report = auditDrawing(ctx.drawing, repair, repair ? ctx.history : undefined);

    if (report.errorsFound === 0) {
      ctx.echo(
        t("audit.echo.clean", { checked: report.entitiesChecked }),
        "info",
      );
      return;
    }

    const shown = report.findings.slice(0, MAX_LISTED_FINDINGS);
    for (const f of shown) {
      ctx.echo(
        t("audit.echo.finding", {
          location: f.location,
          detail: f.detail,
        }),
        repair ? "info" : "error",
      );
    }
    if (report.findings.length > MAX_LISTED_FINDINGS) {
      ctx.echo(
        t("audit.echo.more", {
          count: report.findings.length - MAX_LISTED_FINDINGS,
        }),
        "info",
      );
    }
    ctx.echo(
      t("audit.echo.summary", {
        errors: report.errorsFound,
        fixed: report.errorsFixed,
        checked: report.entitiesChecked,
      }),
      repair || report.errorsFixed === report.errorsFound ? "info" : "error",
    );
  },
};
