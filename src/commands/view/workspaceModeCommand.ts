import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import {
  documentKindOf,
  setActiveWorkspaceMode,
} from "../../state/documents";
import {
  availableWorkspaceModes,
  isModeCompatible,
  workspaceModes,
} from "../../engine/workspaceModes";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * WORKMODE — switch the active Blender-style workflow mode (Drafting,
 * 3D & Parametric, CAM & Fabrication, Sheets & Publishing, Visualization).
 */
export const workspaceModeCommand: CommandDef = {
  id: "view.workspacemode",
  title: "Workflow Mode",
  aliases: ["workmode", "workspacemode"],

  async run(ctx) {
    const docKind = documentKindOf(ctx.drawing);
    const compatible = availableWorkspaceModes().filter((m) =>
      isModeCompatible(m.id, docKind),
    );
    const keywords = compatible.map((m) => m.id);
    const modes = keywords.join(", ");

    const res = await ctx.getString({
      prompt: t("workmode.prompt.pick", { modes }),
      keywords,
    });
    if (res.kind === "cancelled") return;

    const raw = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
    if (!raw) return;

    if (raw === "autoviewport") {
      const next = !useSettingsStore.getState().drafting.workspaceAutoViewport;
      useSettingsStore.getState().setDrafting({ workspaceAutoViewport: next });
      ctx.echo(
        t("workmode.echo.changed", { name: t("interface.workspaceAutoViewport.label") }),
      );
      return;
    }

    const target = workspaceModes().find(
      (m) =>
        m.id.toLowerCase() === raw ||
        t(m.labelKey as StringKey).toLowerCase() === raw ||
        t(m.shortLabelKey as StringKey).toLowerCase() === raw,
    );
    if (!target) {
      ctx.echo(t("workmode.refuse.unknown", { name: raw }), "error");
      return;
    }
    if (!target.available) {
      ctx.echo(
        t("workmode.refuse.unavailable", { name: t(target.labelKey as StringKey) }),
        "error",
      );
      return;
    }
    if (!isModeCompatible(target.id, docKind)) {
      ctx.echo(
        t("workmode.refuse.incompatible", {
          name: t(target.labelKey as StringKey),
          ext: docKind,
        }),
        "error",
      );
      return;
    }

    setActiveWorkspaceMode(target.id);
    ctx.echo(
      t("workmode.echo.changed", { name: t(target.labelKey as StringKey) }),
    );
  },
};
