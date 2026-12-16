import {
  captureActive3DRender,
  hasActiveRender3DCapture,
} from "../../engine/render3d/renderCapture";
import { t } from "../../i18n/t";
import { pickSaveFormats, writeFileBytes } from "../../ipc/commands";
import { exportBaseName } from "../../state/documents";
import type { CommandDef } from "../types";

const RESOLUTIONS: Record<string, readonly [number, number]> = {
  HD: [1280, 720],
  FullHD: [1920, 1080],
  QHD: [2560, 1440],
  "4K": [3840, 2160],
};

function matchResolution(raw: string): readonly [number, number] | null {
  const norm = raw.trim().toLowerCase();
  for (const [k, dims] of Object.entries(RESOLUTIONS)) {
    if (k.toLowerCase() === norm || k.toLowerCase().startsWith(norm)) return dims;
  }
  return null;
}

/**
 * RENDER — capture the active 3D viewport at a high-resolution preset (HD / FullHD / QHD / 4K)
 * and export it to a PNG image file.
 */
export const renderCommand: CommandDef = {
  id: "view.render",
  title: "Render",
  aliases: ["render", "render3d", "renderimage"],

  async run(ctx) {
    if (!hasActiveRender3DCapture()) {
      ctx.echo(t("view.render.echo.need3d"), "error");
      return;
    }

    const ans = await ctx.getValue({
      prompt: t("view.render.prompt.resolution"),
      keywords: Object.keys(RESOLUTIONS),
      emptyKeyword: "FullHD",
    });
    if (ans.kind === "cancelled") return;

    const dims =
      ans.kind === "keyword"
        ? matchResolution(ans.keyword)
        : Object.values(RESOLUTIONS)[ans.value - 1] ?? null;
    if (!dims) {
      ctx.echo(t("view.render.echo.failed"), "error");
      return;
    }

    const [width, height] = dims;
    const baseName = exportBaseName(ctx.drawing);
    const targetPath = await pickSaveFormats(
      `${baseName}.png`,
      [{ label: "PNG", extensions: ["png"] }],
      t("cmd.view.render.title"),
    );
    if (!targetPath) return;

    const png = await captureActive3DRender(width, height);
    if (!png || png.byteLength === 0) {
      ctx.echo(t("view.render.echo.failed"), "error");
      return;
    }

    await writeFileBytes(targetPath, png);
    ctx.echo(
      t("view.render.echo.saved", {
        width: String(width),
        height: String(height),
        file: targetPath,
      }),
      "info",
    );
  },
};
