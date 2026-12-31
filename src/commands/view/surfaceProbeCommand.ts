import { getLightingState } from "../../engine/render3d/lightingRig";
import { probeSurfaceMetrics } from "../../engine/render3d/surfaceProbe";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

export const surfaceProbeCommand: CommandDef = {
  id: "view.surfaceProbe",
  title: "3D Surface Probe",
  aliases: ["probe3d", "luxprobe", "daylightprobe"],
  async run(ctx) {
    const ptRes = await ctx.getPoint({ prompt: t("probe3d.prompt.point") });
    if (ptRes.kind !== "point") return;
    const res = probeSurfaceMetrics(
      { x: ptRes.point.x, y: ptRes.point.y, z: 0 },
      getLightingState(),
      { entities: ctx.drawing.modelSpace().all() },
    );
    ctx.echo(
      t("probe3d.echo.result", {
        lux: String(res.illuminanceLux),
        df: res.daylightFactorPct.toFixed(1),
        utci: res.utciTempC.toFixed(1),
        band: res.comfortBand,
        alt: res.solarAltitudeDeg.toFixed(1),
        az: res.solarAzimuthDeg.toFixed(1),
      }),
    );
  },
};
