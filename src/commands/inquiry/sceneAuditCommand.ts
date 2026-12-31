import { auditDrawingScene, autoFixSceneIssues } from "../../assistant/sceneAudit";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

export const sceneAuditCommand: CommandDef = {
  id: "tools.sceneAudit",
  title: "Scene Health Audit",
  aliases: ["sceneaudit", "visualcritic", "fixscene"],
  async run(ctx) {
    const report = auditDrawingScene(ctx.drawing);
    if (report.issueCount === 0) {
      ctx.echo(t("sceneAudit.echo.clean"));
      return;
    }
    const modeRes = await ctx.getString({
      prompt: t("sceneAudit.prompt.mode", { count: String(report.issueCount) }),
      keywords: ["AutoFix", "ReportOnly"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    if (raw.includes("report")) {
      ctx.echo(
        t("sceneAudit.echo.fixed", {
          fixed: "0",
          total: String(report.issueCount),
        }),
      );
      return;
    }
    const fix = autoFixSceneIssues(ctx.drawing, report);
    ctx.echo(
      t("sceneAudit.echo.fixed", {
        fixed: String(fix.fixedCount),
        total: String(report.issueCount),
      }),
    );
  },
};
