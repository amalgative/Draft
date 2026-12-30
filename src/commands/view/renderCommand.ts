import {
  captureActive3DRender,
  hasActiveRender3DCapture,
  type RenderCaptureOptions,
} from "../../engine/render3d/renderCapture";
import { listCameraBookmarks } from "../../engine/render3d/cameraBookmarks";
import { parseLightingPreset } from "../../engine/render3d/lightingRig";
import { safeFileName } from "../../io/publishList";
import { t, tPlural } from "../../i18n/t";
import { pickSaveFormats, writeFileBytes } from "../../ipc/commands";
import { exportBaseName } from "../../state/documents";
import type { CommandDef } from "../types";

const RESOLUTIONS: Record<string, readonly [number, number]> = {
  HD: [1280, 720],
  FullHD: [1920, 1080],
  QHD: [2560, 1440],
  "4K": [3840, 2160],
  "8K": [7680, 4320],
  "16K": [15360, 8640],
};

const SINGLE_STYLE_KEYWORDS = ["Current", "Studio", "Daylight", "Warm", "Night", "Clay", "Technical", "Transparent"] as const;
const STYLE_KEYWORDS = [...SINGLE_STYLE_KEYWORDS, "Batch", "Turntable"] as const;
const TURNTABLE_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

function parseStyleOptions(styleWord: string): RenderCaptureOptions | undefined {
  const s = styleWord.trim().toLowerCase();
  if (!s || s === "c" || s === "cu" || s === "current") return undefined;
  if (s === "cl" || s === "clay") return { renderStyle: "clay" };
  if (s === "te" || s === "tech" || s === "technical") return { renderStyle: "technical" };
  if (s === "t" || s === "tr" || s === "transparent") return { transparentBackground: true };
  const preset = parseLightingPreset(styleWord);
  return preset ? { lightingPreset: preset } : undefined;
}

function matchResolution(raw: string): readonly [number, number] | null {
  const norm = raw.trim().toLowerCase();
  for (const [k, dims] of Object.entries(RESOLUTIONS)) {
    if (k.toLowerCase() === norm || k.toLowerCase().startsWith(norm)) return dims;
  }
  return null;
}

/**
 * RENDER — capture the active 3D viewport at a high-resolution preset (HD / FullHD / QHD / 4K / 8K / 16K)
 * with optional lighting preset, Clay/Technical matte style, transparent background, or Batch
 * bookmark rendering, exported to PNG.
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

    const styleAns = await ctx.getString({
      prompt: t("view.render.prompt.style"),
      keywords: [...STYLE_KEYWORDS],
      defaultValue: "Current",
    });
    if (styleAns.kind === "cancelled") return;
    const styleWord = (styleAns.kind === "keyword" ? styleAns.keyword : styleAns.value).trim();
    const styleLower = styleWord.toLowerCase();
    const isBatch = styleLower === "batch" || styleLower === "b";
    const isTurntable =
      styleLower === "turntable" || styleLower === "turn" || styleLower === "tt";

    let captureOpts: RenderCaptureOptions | undefined;
    if (isTurntable) {
      const turnStyleAns = await ctx.getString({
        prompt: t("view.render.prompt.style"),
        keywords: [...SINGLE_STYLE_KEYWORDS],
        defaultValue: "Current",
      });
      if (turnStyleAns.kind === "cancelled") return;
      const turnStyleWord = (turnStyleAns.kind === "keyword" ? turnStyleAns.keyword : turnStyleAns.value).trim();
      captureOpts = parseStyleOptions(turnStyleWord);

      const [width, height] = dims;
      const baseName = exportBaseName(ctx.drawing);
      const targetPath = await pickSaveFormats(
        `${baseName}.png`,
        [{ label: "PNG", extensions: ["png"] }],
        t("cmd.view.render.title"),
      );
      if (!targetPath) return;

      const stem = targetPath.replace(/\.png$/i, "");
      let saved = 0;
      for (const deg of TURNTABLE_ANGLES) {
        const png = await captureActive3DRender(width, height, {
          ...(captureOpts ?? {}),
          azimuthDeltaDeg: deg,
        });
        if (png && png.byteLength > 0) {
          await writeFileBytes(`${stem}-${String(deg).padStart(3, "0")}deg.png`, png);
          saved++;
        }
      }
      if (saved === 0) {
        ctx.echo(t("view.render.echo.failed"), "error");
        return;
      }
      ctx.echo(
        tPlural("view.render.echo.batchSaved", saved, {
          width: String(width),
          height: String(height),
        }),
        "info",
      );
      return;
    }

    if (isBatch) {
      const bookmarks = listCameraBookmarks(ctx.drawing.id);
      if (bookmarks.length === 0) {
        ctx.echo(t("view.render.echo.noBookmarks"), "info");
        return;
      }
      const batchStyleAns = await ctx.getString({
        prompt: t("view.render.prompt.style"),
        keywords: [...SINGLE_STYLE_KEYWORDS],
        defaultValue: "Current",
      });
      if (batchStyleAns.kind === "cancelled") return;
      const batchStyleWord = (batchStyleAns.kind === "keyword" ? batchStyleAns.keyword : batchStyleAns.value).trim();
      captureOpts = parseStyleOptions(batchStyleWord);

      const [width, height] = dims;
      const baseName = exportBaseName(ctx.drawing);
      const targetPath = await pickSaveFormats(
        `${baseName}.png`,
        [{ label: "PNG", extensions: ["png"] }],
        t("cmd.view.render.title"),
      );
      if (!targetPath) return;

      const stem = targetPath.replace(/\.png$/i, "");
      let saved = 0;
      for (const bm of bookmarks) {
        const png = await captureActive3DRender(width, height, {
          ...(captureOpts ?? {}),
          bookmarkName: bm.name,
          cameraBookmark: bm,
        });
        if (png && png.byteLength > 0) {
          const safeBm = safeFileName(bm.name, "view");
          await writeFileBytes(`${stem}-${safeBm}.png`, png);
          saved++;
        }
      }
      if (saved === 0) {
        ctx.echo(t("view.render.echo.failed"), "error");
        return;
      }
      ctx.echo(
        tPlural("view.render.echo.batchSaved", saved, {
          width: String(width),
          height: String(height),
        }),
        "info",
      );
      return;
    }

    captureOpts = parseStyleOptions(styleWord);

    const [width, height] = dims;
    const baseName = exportBaseName(ctx.drawing);
    const targetPath = await pickSaveFormats(
      `${baseName}.png`,
      [{ label: "PNG", extensions: ["png"] }],
      t("cmd.view.render.title"),
    );
    if (!targetPath) return;

    const png = await captureActive3DRender(width, height, captureOpts);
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

export const rtBenchCommand: CommandDef = {
  id: "view.rtbench",
  title: "RT Benchmark",
  aliases: ["rtbench", "pathtracebench"],
  transparent: true,

  async run(ctx) {
    const { runPathTraceBenchmark } = await import("../../engine/render3d/pathTracer/benchmark");
    const res = await runPathTraceBenchmark({ width: 320, height: 180, samples: 8 });
    const msStr = res.avgSampleMs < 10 ? res.avgSampleMs.toFixed(1) : String(Math.round(res.avgSampleMs));
    const mrays = (res.raysPerSec / 1e6).toFixed(1);
    ctx.echo(
      t("renderStudio.pt.msPerSpp", { ms: msStr }) +
        " · " +
        t("renderStudio.pt.mraysPerSec", { mrays }) +
        " · " +
        res.capabilities.backend +
        " · " +
        res.capabilities.adapterName +
        " · " +
        (res.capabilities.denoiser ?? "-"),
      "info",
    );
  },
};
