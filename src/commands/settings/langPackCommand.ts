import { t, tPlural } from "../../i18n/t";
import { exportRows, toCsv } from "../../i18n/exchange";
import { effectiveLanguage, ensureLanguageLoaded, languageMeta } from "../../i18n/localeMeta";
import {
  clearCustomOverlay,
  customOverlaySummary,
  importCustomOverlayText,
} from "../../i18n/customOverlay";
import { pickFileToRead, pickSaveAs, readTextFile, writeTextFile } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import { languageLabel } from "../../ui/languageLabel";
import { errorText } from "../errorText";
import type { CommandDef } from "../types";

export const langPackCommand: CommandDef = {
  id: "settings.langpack",
  title: "Language Pack",
  aliases: ["langpack", "i18npack"],

  async run(ctx) {
    const tag = effectiveLanguage(useSettingsStore.getState().drafting.language);
    const label = languageLabel(languageMeta(tag));
    const res = await ctx.getString({
      prompt: t("langPack.prompt.action", { language: label }),
      keywords: ["Export", "Import", "Clear", "Status"],
      defaultValue: "Status",
    });
    if (res.kind !== "keyword") return;

    if (res.keyword === "Status") {
      const { count } = customOverlaySummary(tag);
      if (count > 0) ctx.echo(tPlural("langPack.echo.statusActive", count, { language: label }));
      else ctx.echo(t("langPack.echo.noneStored", { language: label }));
      return;
    }

    if (res.keyword === "Clear") {
      const cleared = clearCustomOverlay(tag);
      if (cleared) ctx.echo(t("langPack.echo.cleared", { language: label }));
      else ctx.echo(t("langPack.echo.noneStored", { language: label }));
      return;
    }

    if (res.keyword === "Export") {
      const path = await pickSaveAs(`draft-i18n-${tag}.csv`, "CSV", "csv");
      if (!path) return;
      await ensureLanguageLoaded(tag);
      const rows = exportRows(tag);
      await writeTextFile(path, toCsv(rows));
      ctx.echo(t("langPack.echo.exported", { language: label, count: String(rows.length), path }));
      return;
    }

    if (res.keyword === "Import") {
      const path = await pickFileToRead(t("cmd.settings.langpack.title"), "Language Pack", ["csv", "json"]);
      if (!path) return;
      let text: string;
      try {
        text = await readTextFile(path);
      } catch (e) {
        ctx.echo(t("langPack.refuse.read", { detail: errorText(e) }), "error");
        return;
      }
      const resImport = importCustomOverlayText(tag, text);
      if (resImport.problems.length > 0) {
        const first = resImport.problems[0]!;
        ctx.echo(
          t("langPack.echo.importProblems", {
            count: String(resImport.problems.length),
            path,
            key: first.key,
            detail: first.detail,
          }),
          "error",
        );
        return;
      }
      if (resImport.acceptedCount === 0) {
        ctx.echo(t("langPack.echo.importEmpty", { path }), "error");
        return;
      }
      ctx.echo(
        t("langPack.echo.imported", {
          accepted: String(resImport.acceptedCount),
          language: label,
          path,
        }),
      );
    }
  },
};
