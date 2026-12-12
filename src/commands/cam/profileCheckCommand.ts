import { checkProfiles, type ProfileCheck, type UnexaminedReason } from "../../engine/cam/profileCheck";
import type { Point } from "../../engine/geometry/vec";
import type { Entity } from "../../engine/scene/entity";
import { toUcs } from "../../engine/scene/ucs";
import { entityTypeName } from "../../i18n/entityTypeName";
import { t, tPlural } from "../../i18n/t";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";

/**
 * PROFILECHECK — will this selection cut? CAM slice S1 (`docs/internal/CAM_SCOPE.md` §3).
 *
 * **An inquiry, and it behaves like §6.12's**: it changes nothing, makes no undo
 * step and leaves the selection alone. It reports and stops. The findings are
 * `checkProfiles`' — this file only words them, because S2's export runs the same
 * check and must not get a different answer from the one the drafter read.
 *
 * ⚠ **No highlighting, and that is a decision rather than an omission.** The only
 * existing mechanism for pointing at objects after a command is `setSelection`,
 * and §6.12's inquiry commands deliberately do not disturb the selection. So each
 * finding is named by WHERE it is, in the current UCS as ID reports a point,
 * which a drafter can type straight back in or zoom to.
 *
 * ⚠ **Its own namespace, `cam.`**, filed in Modify beside the inquiries and in a
 * ribbon group of its own. Every CAM command to come (profile export, kerf) goes
 * in that group, so a later work-mode can lift the group out whole.
 */

/** Per finding kind; past it the rest are counted. The reason is LIST's. */
const CAP = 10;

export const profileCheckCommand: CommandDef = {
  id: "cam.profilecheck",
  title: "Profile Check",
  aliases: ["profilecheck"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("profileCheck.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;
    const entities = sel.ids.map((id) => ctx.drawing.get(id)).filter((e): e is Entity => e !== undefined);
    const result = checkProfiles(entities, {
      block: (id) => ctx.drawing.block(id),
      arrayItems: (e) => ctx.drawing.arrayItems(e),
    });
    for (const line of describeProfileCheck(ctx, result)) ctx.echo(line);
  },
};

/** A point in the current UCS — ID's reading, so it can be typed back in. */
const at = (ctx: CommandContext, p: Point): string => {
  const u = toUcs(ctx.drawing.ucs.current, p);
  return `(${fmtLen(u.x)}, ${fmtLen(u.y)})`;
};

/**
 * A length that may be far below the display precision.
 *
 * ⚠⚠ **A gap of 1e-7 formats as `0.0000`** at four decimals, and "the ends are
 * 0.0000 apart" reads as "they meet" — the one thing the report exists to say is
 * not so. Below what the formatter can show, the number is given in full.
 */
const small = (n: number): string => {
  const shown = fmtLen(n);
  return n > 0 && !/[1-9]/.test(shown) ? n.toPrecision(2) : shown;
};

/** The lines PROFILECHECK echoes, in order. */
export function describeProfileCheck(ctx: CommandContext, r: ProfileCheck): string[] {
  const out: string[] = [];
  const capped = <T>(items: readonly T[], say: (item: T) => string | string[]): void => {
    for (const item of items.slice(0, CAP)) out.push(...[say(item)].flat());
    if (items.length > CAP) out.push(tPlural("profileCheck.echo.more", items.length - CAP));
  };

  const parts = r.contours.filter((c) => c.role === "part");
  const holes = r.contours.filter((c) => c.role === "hole");
  if (!r.contours.length && !r.open.length) {
    out.push(t("profileCheck.echo.nothingToCut"));
  } else {
    out.push(tPlural("profileCheck.echo.parts", parts.length));
    out.push(tPlural("profileCheck.echo.holes", holes.length));
  }

  const against = r.contours.filter((c) => c.againstConvention).length;
  if (against) out.push(tPlural("profileCheck.echo.againstConvention", against));
  const inexact = r.contours.filter((c) => !c.exact).length;
  if (inexact) out.push(tPlural("profileCheck.echo.inexact", inexact));

  if (r.open.length) {
    out.push(tPlural("profileCheck.echo.open", r.open.length));
    capped(r.open, (c) => {
      const line = t("profileCheck.echo.openChain", {
        gap: small(c.gap),
        from: at(ctx, c.start.at),
        to: at(ctx, c.end.at),
      });
      // The nearest loose end, when it is on ANOTHER chain and nearer than this
      // chain's own other end — the bridge S3 would consider first.
      const near = [c.start, c.end]
        .map((e) => ({ e, n: e.nearest }))
        .filter((x) => x.n && x.n.path !== r.open.indexOf(c) && x.n.distance < c.gap)
        .sort((x, y) => x.n!.distance - y.n!.distance)[0];
      // ⚠ Its own LINE rather than appended: two keyed sentences glued with a
      // space is punctuation belonging to the code instead of the language.
      return near
        ? [
            line,
            t("profileCheck.echo.nearestEnd", {
              gap: small(near.n!.distance),
              at: at(ctx, near.e.at),
              other: at(ctx, near.n!.at),
            }),
          ]
        : line;
    });
  }
  capped(r.branches, (b) => t("profileCheck.echo.branch", { ends: b.ends, at: at(ctx, b.at) }));
  capped(r.overlaps, (o) =>
    t("profileCheck.echo.overlap", {
      at: at(ctx, o.at),
      a: entityTypeName(o.a.leaf.type),
      b: entityTypeName(o.b.leaf.type),
    }),
  );
  capped(
    r.contours.filter((c) => c.selfCrossings.length),
    (c) =>
      tPlural("profileCheck.echo.selfCrossing", c.selfCrossings.length, { at: at(ctx, c.selfCrossings[0]) }),
  );
  capped(r.crossings, (c) => t("profileCheck.echo.crossing", { at: at(ctx, c.at) }));
  capped(r.facets, (f) =>
    tPlural("profileCheck.echo.faceted", f.spans, {
      radius: fmtLen(f.radius),
      center: at(ctx, f.center),
    }),
  );

  const problems =
    r.open.length +
    r.branches.length +
    r.overlaps.length +
    r.crossings.length +
    r.facets.length +
    r.contours.filter((c) => c.selfCrossings.length).length;
  if (r.contours.length && !problems) out.push(t("profileCheck.echo.clean"));

  // ⚠ LAST and ALWAYS when there is anything: a check that does not say what it
  // did not look at reads as having looked at everything (CAM_SCOPE §4).
  const byReason = new Map<UnexaminedReason, string[]>();
  for (const u of r.unexamined) {
    const list = byReason.get(u.reason) ?? [];
    // "text (3)" — a label and a count, which is format rather than prose, so it
    // needs no plural agreement with a noun `entityTypeName` returns bare.
    list.push(`${entityTypeName(u.type)} (${u.count})`);
    byReason.set(u.reason, list);
  }
  for (const [reason, types] of byReason) {
    out.push(t(UNEXAMINED_KEY[reason], { types: types.join(", ") }));
  }
  return out;
}

/** One key per reason, so each language words the reason whole. */
const UNEXAMINED_KEY = {
  notLinework: "profileCheck.echo.unexamined.notLinework",
  threeD: "profileCheck.echo.unexamined.threeD",
  offPlane: "profileCheck.echo.unexamined.offPlane",
  nonUniformScale: "profileCheck.echo.unexamined.nonUniformScale",
  missingDefinition: "profileCheck.echo.unexamined.missingDefinition",
  notFinite: "profileCheck.echo.unexamined.notFinite",
  degenerate: "profileCheck.echo.unexamined.degenerate",
} as const satisfies Record<UnexaminedReason, string>;
