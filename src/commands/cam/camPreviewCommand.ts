import {
  clearCamPreview,
  getCamPreview,
  setCamPreview,
  type CamPreviewLead,
  type CamPreviewPath,
} from "../../engine/cam/camPreviewStore";
import { extractDrillHoles } from "../../engine/cam/drillToolpath";
import { generatePocketToolpath } from "../../engine/cam/pocketToolpath";
import { planProfileExport } from "../../engine/cam/profileExport";
import { computeLeadIn } from "../../engine/cam/profileTabs";
import type { Point } from "../../engine/geometry/vec";
import type { Entity } from "../../engine/scene/entity";
import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { fmtLen } from "../format";
import type { CommandDef } from "../types";
import { lookupsOf, refusedProfileExportPlan, storedKerf } from "./profileOutCommand";

function buildRapids(paths: readonly CamPreviewPath[]): { from: Point; to: Point }[] {
  const rapids: { from: Point; to: Point }[] = [];
  for (let i = 1; i < paths.length; i++) {
    const prev = paths[i - 1]!.vertices;
    const next = paths[i]!.vertices;
    if (prev.length === 0 || next.length === 0) continue;
    const from = paths[i - 1]!.closed ? prev[0]! : prev[prev.length - 1]!;
    const to = next[0]!;
    if (Math.hypot(to.x - from.x, to.y - from.y) > 1e-6) {
      rapids.push({ from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } });
    }
  }
  return rapids;
}

export const camPreviewCommand: CommandDef = {
  id: "cam.preview",
  title: "CAM Toolpath Preview",
  aliases: ["campreview", "toolpathpreview"],

  async run(ctx) {
    const kwProfile = t("cam.preview.kw.profile");
    const kwPocket = t("cam.preview.kw.pocket");
    const kwDrill = t("cam.preview.kw.drill");
    const kwClear = t("cam.preview.kw.clear");
    const defaultMode = getCamPreview() ? kwClear : kwProfile;

    const modeRes = await ctx.getString({
      prompt: t("cam.preview.prompt.mode", { mode: defaultMode }),
      keywords: [kwProfile, kwPocket, kwDrill, kwClear],
      defaultValue: defaultMode,
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    if (raw === kwClear.toLowerCase() || raw === "clear") {
      clearCamPreview();
      ctx.echo(t("cam.preview.echo.cleared"));
      return;
    }

    const isDrill = raw === kwDrill.toLowerCase() || raw.startsWith("dri");
    const isPocket = raw === kwPocket.toLowerCase() || raw.startsWith("poc");
    const sel = await ctx.getSelection({ prompt: t("profileCheck.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;
    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);

    if (isDrill) {
      const holes = extractDrillHoles(entities);
      if (holes.length === 0) {
        ctx.echo(t("cam.drill.refuse.empty"), "error");
        return;
      }
      const drillPoints = holes.map((h) => ({ x: h.x, y: h.y }));
      const rapids: { from: Point; to: Point }[] = [];
      for (let i = 1; i < drillPoints.length; i++) {
        rapids.push({ from: drillPoints[i - 1]!, to: drillPoints[i]! });
      }
      setCamPreview({ paths: [], rapids, leadIns: [], tabs: [], drillPoints, mode: "drill" });
      ctx.echo(
        t("cam.preview.echo.shown", {
          paths: tPlural("cam.drill.holes", drillPoints.length),
          rapids: String(rapids.length),
        }),
      );
      return;
    }

    const kerf = isPocket ? 0 : storedKerf();
    const plan = planProfileExport(entities, lookupsOf(ctx.drawing), undefined, kerf);
    if (refusedProfileExportPlan(ctx, plan)) return;

    const unit = useSettingsStore.getState().units.baseUnit;
    const imperial = unit === "inches" || unit === "feet";

    if (isPocket) {
      const defaultDia = imperial ? 0.25 : 6;
      const diaRes = await ctx.getValue({
        prompt: t("cam.pocket.prompt.toolDiameter", { size: fmtLen(defaultDia) }),
        defaultValue: defaultDia,
        validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("cam.pocket.validate.diameter")),
      });
      if (diaRes.kind !== "value") return;

      const stepRes = await ctx.getValue({
        prompt: t("cam.pocket.prompt.stepover", { pct: "50" }),
        defaultValue: 50,
        validate: (v) => (Number.isFinite(v) && v >= 10 && v <= 95 ? null : t("cam.pocket.validate.stepover")),
      });
      if (stepRes.kind !== "value") return;

      const pocket = generatePocketToolpath(plan, {
        toolDiameter: diaRes.value,
        stepover: stepRes.value / 100,
        direction: "inside-out",
      });
      if (pocket.ringCount === 0) {
        ctx.echo(t("cam.pocket.refuse.empty"), "error");
        return;
      }

      const paths: CamPreviewPath[] = pocket.rings.map((r) => ({
        vertices: r.vertices,
        closed: true,
        role: "pocket",
      }));
      const rapids = buildRapids(paths);
      setCamPreview({ paths, rapids, leadIns: [], tabs: [], mode: "pocket" });
      ctx.echo(
        t("cam.preview.echo.shown", {
          paths: tPlural("cam.preview.paths", paths.length),
          rapids: String(rapids.length),
        }),
      );
      return;
    }

    const ordered = [
      ...plan.paths.filter((p) => p.role === "hole"),
      ...plan.paths.filter((p) => p.role === "part"),
      ...plan.paths.filter((p) => p.role === "open"),
    ];
    const leadLength = imperial ? 0.125 : 2;
    const leadIns: CamPreviewLead[] = [];
    for (const p of ordered) {
      if (p.vertices.length < 2) continue;
      const lead = computeLeadIn(p, { length: leadLength });
      if (lead) leadIns.push({ from: lead.entry, to: lead.start });
    }
    const paths: CamPreviewPath[] = ordered.map((p) => ({
      vertices: p.vertices,
      closed: p.closed,
      role: p.role,
    }));
    const rapids = buildRapids(paths);
    setCamPreview({ paths, rapids, leadIns, tabs: [], mode: "profile" });
    ctx.echo(
      t("cam.preview.echo.shown", {
        paths: tPlural("cam.preview.paths", paths.length),
        rapids: String(rapids.length),
      }),
    );
  },
};
