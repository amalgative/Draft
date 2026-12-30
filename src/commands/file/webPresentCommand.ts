import { buildInteractivePresentationHtml } from "../../io/webPresentExport";
import { exportBaseName } from "../../state/documents";
import { pickSaveAs, writeTextFile } from "../../ipc/commands";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

function downloadHtmlBrowser(filename: string, html: string): void {
  if (typeof document === "undefined" || typeof Blob === "undefined") return;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const webPresentCommand: CommandDef = {
  id: "file.webPresent",
  title: "Export Interactive HTML Deck",
  aliases: ["webexport", "present", "clientdeck"],
  async run(ctx) {
    const entities = [...ctx.drawing.all()];
    if (entities.length === 0) {
      ctx.refuse(t("webPresent.refuse.empty"));
      return;
    }

    const baseName = exportBaseName(ctx.drawing);
    const html = buildInteractivePresentationHtml({
      title: baseName,
      entities,
    });

    const picked = await pickSaveAs(`${baseName}.html`, "HTML", "html").catch(() => null);

    if (picked) {
      await writeTextFile(picked, html);
    } else {
      downloadHtmlBrowser(`${baseName}.html`, html);
    }

    ctx.echo(
      t("webPresent.echo.exported", {
        entities: String(entities.length),
      }),
    );
  },
};
