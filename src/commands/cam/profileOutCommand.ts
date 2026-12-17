import type {
  ProfileExportPlan,
  Refusal,
} from "../../engine/cam/profileExport";
import { checkProfiles, type UnexaminedReason } from "../../engine/cam/profileCheck";
import type { Point } from "../../engine/geometry/vec";
import type { Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import { toUcs } from "../../engine/scene/ucs";
import { unitName } from "../../engine/units/units";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { StringKey } from "../../i18n/catalog";
import { t, tPlural } from "../../i18n/t";
import { pickSaveAs, writeTextFile } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";
import { errorText } from "../errorText";
import { exportBaseName } from "../../state/documents";

/**
 * PROFILEOUT — a cut file for a laser, from a selection. CAM slices S2 and S3
 * (`docs/internal/CAM_SCOPE.md` §3). The pipeline is `profileExport.ts`'s; this file asks, and
 * words what it found.
 *
 * **Two doors, one writer.** The command takes a SELECTION and asks for the
 * healing tolerance and the KERF (S6); EXPORT's "Laser profiles" row
 * (`PROFILE_EXPORT_ROW`) has no selection and no prompt, so it cuts the WHOLE
 * DRAWING — model space, what is visible — at the default tolerance and the kerf
 * last given to PROFILEOUT (`drafting.camKerf`). Both go through `writeProfiles`,
 * so the two cannot write or report differently, and both SAY the kerf they used.
 *
 * ⚠ **Refusals are decided BEFORE the save dialog** — the ordering `saveFormats.ts`
 * keeps for STL: a drafter is not asked where to put a file that will not be
 * written.
 */

/** Per list; past it the rest are counted. S1's figure, for S1's reason. */
const CAP = 10;

export const lookupsOf = (d: Drawing) => ({
  block: (id: string) => d.block(id),
  arrayItems: (e: Parameters<Drawing["arrayItems"]>[0]) => d.arrayItems(e),
});

/** The two files a cut can be written as. */
type ProfileFormat = "dxf" | "svg";

export const profileOutCommand: CommandDef = {
  id: "cam.profileout",
  title: "Profile Export",
  aliases: ["profileout"],
  run: (ctx) => runProfileExport(ctx, "dxf"),
};

/**
 * PROFILESVG — the same cut as PROFILEOUT, written as SVG for laser software
 * that takes SVG.
 *
 * ⚠⚠ **A command of its own rather than a format choice in PROFILEOUT's save
 * dialog, and that is deliberate.** In a browser there is no dialog to choose a
 * format in — `pickSaveFormats` downloads its default row — so an SVG reachable
 * only from a dialog row would not be reachable there at all, and §11.1's rule is
 * that a drafter NAMES every export by a command (`DXFOUT`, `STLOUT`, …). The
 * prompts, the plan and the report are PROFILEOUT's own (`runProfileExport`), so
 * the two cannot cut differently; only the writer differs.
 */
export const profileSvgCommand: CommandDef = {
  id: "cam.profilesvg",
  title: "Profile SVG Export",
  aliases: ["profilesvg"],
  run: (ctx) => runProfileExport(ctx, "svg"),
};

/** Both commands: select, ask the gap and the kerf, plan, refuse or write. */
async function runProfileExport(ctx: CommandContext, format: ProfileFormat): Promise<void> {
  const sel = await ctx.getSelection({ prompt: t("profileCheck.prompt.select"), useExisting: true });
  if (sel.kind !== "selection" || !sel.ids.length) return;
  const entities = sel.ids.map((id) => ctx.drawing.get(id)).filter((e): e is Entity => e !== undefined);

  // The default is proportional to THIS selection's extent, so it is measured
  // before it is offered — the number in the prompt is the number Enter takes.
  const { defaultHealTolerance, planProfileExport } = await import("../../engine/cam/profileExport");
  const suggested = defaultHealTolerance(checkProfiles(entities, lookupsOf(ctx.drawing)));
  const answer = await ctx.getValue({
    prompt: t("profileOut.prompt.tolerance", { size: size(suggested) }),
    defaultValue: suggested,
    validate: (v) => (Number.isFinite(v) && v >= 0 ? null : t("profileOut.validate.tolerance")),
  });
  if (answer.kind !== "value") return;
  // ⚠ Enter takes the default and is REPORTED as the default: equal numbers,
  // but the sentence explaining where the number came from differs.
  const tolerance = answer.value === suggested ? undefined : answer.value;

  // ⚠ The kerf, in DRAWING units and saying which: a beam width typed in
  // millimetres into an inch drawing would be twenty-five times too wide.
  const kerfDefault = storedKerf();
  const kerfAnswer = await ctx.getValue({
    prompt: t("profileOut.prompt.kerf", {
      unit: unitName(useSettingsStore.getState().units.baseUnit),
      size: size(kerfDefault),
    }),
    defaultValue: kerfDefault,
    validate: (v) => (Number.isFinite(v) && v >= 0 ? null : t("profileOut.validate.kerf")),
  });
  if (kerfAnswer.kind !== "value") return;
  const kerf = kerfAnswer.value;
  // Remembered: the next PROFILEOUT offers it, and EXPORT's row uses it.
  useSettingsStore.getState().setDrafting({ camKerf: kerf });

  const plan = planProfileExport(entities, lookupsOf(ctx.drawing), tolerance, kerf);
  if (refusedProfileExportPlan(ctx, plan)) return;
  const row = format === "svg" ? PROFILE_SVG_ROW : PROFILE_EXPORT_ROW;
  const path = await pickSaveAs(`${exportBaseName(ctx.drawing)}.${row.extension}`, row.label(), row.extension);
  if (!path) return;
  await writeProfiles(ctx, path, plan, 0, format);
}

/**
 * EXPORT's row. ⚠ **Not in `SAVE_FORMATS`**: it writes `.dxf`, which that table's
 * one-writer-per-extension rule exists to prevent, and it is not the drawing in
 * another format — it is a manufacturing file derived from it, which SAVE AS is
 * not for. EXPORT offers it beside the DXF row and tells the two apart by the ROW
 * chosen (`ui/common/fileDialogChoice.ts`), never by the extension.
 */
export const PROFILE_EXPORT_ROW = {
  extension: "dxf",
  command: "cam.profileout",
  /** The row's label, looked up when the dialog is built so it follows the language. */
  label: (): string => t("fileDialog.format.camProfiles"),
  async write(ctx: CommandContext, path: string): Promise<boolean> {
    const { entities, hidden } = cuttableContents(ctx.drawing);
    const { planProfileExport } = await import("../../engine/cam/profileExport");
    const plan = planProfileExport(entities, lookupsOf(ctx.drawing), undefined, storedKerf());
    if (refusedProfileExportPlan(ctx, plan)) return false;
    return writeProfiles(ctx, path, plan, hidden);
  },
};

/**
 * EXPORT's SVG row — `PROFILE_EXPORT_ROW`'s cut, whole drawing, default gap
 * tolerance and the remembered kerf, written as SVG. ⚠ `.svg` has no other
 * writer, so unlike the DXF row EXPORT can dispatch it by extension alone.
 */
export const PROFILE_SVG_ROW = {
  extension: "svg",
  command: "cam.profilesvg",
  label: (): string => t("fileDialog.format.camProfilesSvg"),
  async write(ctx: CommandContext, path: string): Promise<boolean> {
    const { entities, hidden } = cuttableContents(ctx.drawing);
    const { planProfileExport } = await import("../../engine/cam/profileExport");
    const plan = planProfileExport(entities, lookupsOf(ctx.drawing), undefined, storedKerf());
    if (refusedProfileExportPlan(ctx, plan)) return false;
    return writeProfiles(ctx, path, plan, hidden, "svg");
  },
};

/**
 * The kerf in settings, or 0 — a settings file is hand-editable, and a negative
 * or non-numeric kerf there must not reach the offset.
 */
export function storedKerf(): number {
  const k = useSettingsStore.getState().drafting.camKerf;
  return typeof k === "number" && Number.isFinite(k) && k > 0 ? k : 0;
}

/**
 * The whole drawing, as EXPORT's row cuts it: model space, visible.
 *
 * ⚠ **Visible only, and the rest COUNTED.** A layer turned off is the drafter
 * saying "not this" — construction, an old revision, the dimensions — and a cut
 * file that sent it to the laser anyway would cut what they hid. A consumed
 * profile (§16.11) is a solid's source, not drawing content, and is skipped as
 * DXFOUT skips it: silently, because it was never shown.
 */
export function cuttableContents(d: Drawing): { entities: Entity[]; hidden: number } {
  const entities: Entity[] = [];
  let hidden = 0;
  for (const e of d.modelSpace().ordered()) {
    if (e.consumedBy) continue;
    if (!d.visible(e)) {
      hidden++;
      continue;
    }
    entities.push(e);
  }
  return { entities, hidden };
}

/** Echo the refusals and record one, or return false when there are none. */
export function refusedProfileExportPlan(ctx: CommandContext, plan: ProfileExportPlan): boolean {
  if (!plan.refusals.length) return false;
  if (plan.refusals.some((r) => r.kind === "nothingToCut")) {
    ctx.refuse(t("profileCheck.echo.nothingToCut"));
    return true;
  }
  ctx.refuse(t("profileOut.refuse.headline"));
  const geometric = plan.refusals.filter((r): r is Extract<Refusal, { at: Point }> => r.at !== null);
  const kerf = size(plan.kerf);
  for (const r of geometric.slice(0, CAP)) {
    const where = at(ctx, r.at);
    // ⚠ The width is MEASURED (`kerf.ts`), and said beside the kerf it lost to,
    // so the drafter can see by how much.
    const line =
      r.kind === "narrowFeature"
        ? t("profileOut.refuse.narrowFeature", { at: where, width: size(r.width), kerf })
        : r.kind === "kerfCrossing"
          ? t("profileOut.refuse.kerfCrossing", { at: where, kerf })
          : t(REFUSAL_KEY[r.kind], { at: where });
    ctx.echo(line, "error");
  }
  if (geometric.length > CAP) ctx.echo(tPlural("profileCheck.echo.more", geometric.length - CAP), "error");
  if (plan.refusals.some((r) => r.kind === "nonUniformScale")) {
    const types = plan.check.unexamined
      .filter((u) => u.reason === "nonUniformScale")
      .map((u) => `${entityTypeName(u.type)} (${u.count})`)
      .join(", ");
    ctx.echo(t("profileOut.refuse.nonUniformScale", { types }), "error");
  }
  return true;
}

const REFUSAL_KEY = {
  selfCrossing: "profileOut.refuse.selfCrossing",
  contourCrossing: "profileOut.refuse.contourCrossing",
  contourOverlap: "profileOut.refuse.contourOverlap",
} as const satisfies Record<Exclude<Extract<Refusal, { at: Point }>["kind"], "narrowFeature" | "kerfCrossing">, StringKey>;

/**
 * Write the plan to `path` and report — the one place either door writes.
 *
 * ⚠ DXFVERSION and the unit are read HERE, once, and used for both the file and
 * the sentence about it: the DXF row's rule in `saveFormats.ts`, for the defect
 * it records.
 */
async function writeProfiles(
  ctx: CommandContext,
  path: string,
  plan: ProfileExportPlan,
  hidden: number,
  format: ProfileFormat = "dxf",
): Promise<boolean> {
  const unit = useSettingsStore.getState().units.baseUnit;
  if (format === "svg") {
    // ⚠ The SAME plan, the SAME paths: only the writer differs from the DXF's.
    const { writeProfileSvg } = await import("../../engine/cam/profileSvg");
    const { text, report } = writeProfileSvg(plan.paths, ctx.drawing.layers(), exportBaseName(ctx.drawing), unit);
    const file = /\.svg$/i.test(path) ? path : `${path}.svg`;
    try {
      await writeTextFile(file, text);
    } catch (err) {
      ctx.echo(t("profileOut.refuse.svgFailed", { error: errorText(err) }), "error");
      return false;
    }
    const headline = tPlural("profileOut.echo.writtenSvg", plan.paths.length, {
      width: fmtLen(report.width),
      height: fmtLen(report.height),
      unit: report.unit,
    });
    for (const line of describeProfileExport(ctx, plan, hidden, headline)) ctx.echo(line);
    // ⚠ A unitless drawing has no real size, and the file had to be given one.
    if (report.unitAssumed) ctx.echo(t("profileOut.echo.svgUnitAssumed"), "error");
    return true;
  }
  const version = useSettingsStore.getState().drafting.dxfVersion;
  const { writeProfileDxf } = await import("../../engine/cam/profileExport");
  const { text, report } = writeProfileDxf(plan.paths, ctx.drawing.layers(), exportBaseName(ctx.drawing), version, unit);
  const file = /\.dxf$/i.test(path) ? path : `${path}.dxf`;
  try {
    await writeTextFile(file, text);
  } catch (err) {
    ctx.echo(t("export.refuse.dxfFailed", { error: errorText(err) }), "error");
    return false;
  }
  const headline = tPlural("profileOut.echo.written", plan.paths.length, { version });
  for (const line of describeProfileExport(ctx, plan, hidden, headline)) ctx.echo(line);
  // The writer's own losses — the unit on R12, palette colours — each on its
  // own line, as DXFOUT reports them.
  for (const note of report.degraded) ctx.echo(note, "error");
  return true;
}

/** A point in the current UCS, as PROFILECHECK names one. */
const at = (ctx: CommandContext, p: Point): string => {
  const u = toUcs(ctx.drawing.ucs.current, p);
  return `(${fmtLen(u.x)}, ${fmtLen(u.y)})`;
};

/** A length that may be far below the display precision — PROFILECHECK's rule. */
const size = (n: number): string => {
  const shown = fmtLen(n);
  return n > 0 && !/[1-9]/.test(shown) ? n.toPrecision(2) : shown;
};

/**
 * The lines a successful export echoes, in order. `headline` is the writer's own
 * first line — the DXF's version, or the SVG's size — and everything after it is
 * the plan's, so a DXF and an SVG of one cut report it in the same words.
 */
export function describeProfileExport(
  ctx: CommandContext,
  plan: ProfileExportPlan,
  hidden: number,
  headline: string,
): string[] {
  const out: string[] = [];
  const capped = <T>(items: readonly T[], say: (item: T) => string): void => {
    for (const item of items.slice(0, CAP)) out.push(say(item));
    if (items.length > CAP) out.push(tPlural("profileCheck.echo.more", items.length - CAP));
  };
  const paths = plan.paths;

  out.push(headline);
  const parts = paths.filter((p) => p.role === "part").length;
  const holes = paths.filter((p) => p.role === "hole").length;
  if (parts || holes) {
    out.push(tPlural("profileCheck.echo.parts", parts));
    out.push(tPlural("profileCheck.echo.holes", holes));
  }
  const reversed = paths.filter((p) => p.reversed).length;
  if (reversed) out.push(tPlural("profileOut.echo.reversed", reversed));

  // ⚠ The kerf is said on EVERY export, none included — the EXPORT row uses a
  // remembered number, and a size change nobody was told about is CAM_SCOPE §4's
  // first way for this to be dishonest.
  if (plan.kerf > 0) {
    out.push(t("profileOut.echo.kerf", { kerf: size(plan.kerf), half: size(plan.kerf / 2) }));
    const open = paths.filter((p) => !p.closed).length;
    if (open) out.push(tPlural("profileOut.echo.kerfOpen", open));
  } else {
    out.push(t("profileOut.echo.kerfNone"));
  }

  // ⚠ The tolerance is said on EVERY export, bridges or none: a drafter who is
  // told only about the gaps that WERE closed cannot tell "none were this small"
  // from "healing was off".
  out.push(
    plan.defaulted
      ? t("profileOut.echo.toleranceDefault", { size: size(plan.tolerance) })
      : t("profileOut.echo.toleranceSet", { size: size(plan.tolerance) }),
  );
  // ⚠⚠ EVERY bridge, never capped — CAM_SCOPE §4: a healed gap nobody was told
  // about is one of the three things that would make this dishonest.
  for (const b of plan.bridges) {
    out.push(t("profileOut.echo.bridge", { size: size(b.size), from: at(ctx, b.from), to: at(ctx, b.to) }));
  }
  capped(plan.ambiguous, (p) => t("profileOut.echo.ambiguous", { at: at(ctx, p), size: size(plan.tolerance) }));

  // ⚠⚠ S4: EVERY removal, never capped — the bridges' rule, for the bridges'
  // reason: a line the drafter drew that the laser will not cut is a change to
  // their file, and CAM_SCOPE §4 names an unreported change as dishonest. The
  // tolerance is said whenever anything was merged, so "within what" is known.
  if (plan.merges.length) {
    out.push(t("profileOut.echo.mergeTolerance", { size: size(plan.mergeTolerance) }));
    for (const m of plan.merges) {
      out.push(
        t(m.outline ? "profileOut.echo.mergedOutline" : "profileOut.echo.merged", {
          length: size(m.length),
          at: at(ctx, m.at),
        }),
      );
    }
  }

  // S5: the curves now arcs, the tolerance they were fitted within.
  if (plan.fit.curves) {
    out.push(
      tPlural("profileOut.echo.curvesFitted", plan.fit.curves, { arcs: plan.fit.arcs, size: size(plan.fit.tolerance) }),
    );
  }

  if (plan.open.length) {
    out.push(tPlural("profileOut.echo.open", plan.open.length));
    capped(plan.open, (c) =>
      t("profileCheck.echo.openChain", { gap: size(c.gap), from: at(ctx, c.start.at), to: at(ctx, c.end.at) }),
    );
  }
  capped(plan.branches, (b) => t("profileCheck.echo.branch", { ends: b.ends, at: at(ctx, b.at) }));
  capped(plan.openOverlaps, (o) =>
    t("profileCheck.echo.overlap", { at: at(ctx, o.at), a: entityTypeName(o.a.leaf.type), b: entityTypeName(o.b.leaf.type) }),
  );
  capped(plan.openCrossings, (c) => t("profileCheck.echo.crossing", { at: at(ctx, c.at) }));
  capped(plan.check.facets, (f) =>
    tPlural("profileCheck.echo.faceted", f.spans, { radius: fmtLen(f.radius), center: at(ctx, f.center) }),
  );
  const faceted = paths.filter((p) => p.faceted).length;
  if (faceted) out.push(tPlural("profileOut.echo.curvesFaceted", faceted, { size: size(plan.check.tolerance.near) }));
  const mixed = paths.filter((p) => p.mixedLayers);
  if (mixed.length) out.push(tPlural("profileOut.echo.mixedLayers", mixed.length, { at: at(ctx, mixed[0].at) }));

  // ⚠ LAST and ALWAYS when there is anything: what did not go to the laser.
  if (hidden) out.push(tPlural("profileOut.echo.hidden", hidden));
  const byReason = new Map<LeftOutReason, string[]>();
  for (const u of plan.leftOut) {
    if (u.reason === "nonUniformScale") continue; // refused, never left out
    const list = byReason.get(u.reason) ?? [];
    list.push(`${entityTypeName(u.type)} (${u.count})`);
    byReason.set(u.reason, list);
  }
  for (const [reason, types] of byReason) out.push(t(LEFT_OUT_KEY[reason], { types: types.join(", ") }));
  return out;
}

type LeftOutReason = Exclude<UnexaminedReason, "nonUniformScale">;

/** One key per reason, so each language words the reason whole. */
const LEFT_OUT_KEY = {
  notLinework: "profileOut.echo.leftOut.notLinework",
  threeD: "profileOut.echo.leftOut.threeD",
  offPlane: "profileOut.echo.leftOut.offPlane",
  missingDefinition: "profileOut.echo.leftOut.missingDefinition",
  notFinite: "profileOut.echo.leftOut.notFinite",
  degenerate: "profileOut.echo.leftOut.degenerate",
} as const satisfies Record<LeftOutReason, StringKey>;
