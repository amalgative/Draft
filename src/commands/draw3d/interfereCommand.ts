import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE, solidFacesOf } from "../../engine/scene/entity";
import type { Layer } from "../../engine/scene/layer";
import { interferences, loadKernel, operandRefusal, type Clash } from "../../engine/scene/boolean";
import { solidKindTermOf } from "../../engine/scene/solidKindTerm";
import { solidKindName } from "./solidKindName";

/**
 * INTERFERE — where solids clash (spec.md §16.12).
 *
 * §16.12 called this "genuinely valuable in coordination work and nearly free
 * once intersection exists, but it needs a results surface to be useful, and that
 * is a §11.4 panel". The geometry half was indeed nearly free. The results
 * surface is the part that had to be decided, and this builds the two a drafter
 * can act on WITHOUT the panel:
 *
 *   - **The command line lists every clash**, worst first, naming both bodies
 *     and how much solid they share. A coordination list is worked from the top.
 *   - **The clashes can be drawn as solids** on their own layer, which is the
 *     surface that actually matters: a number tells a drafter there is a problem,
 *     a body sitting inside the model tells them WHERE.
 *
 * What the panel would add is recorded in `spec.md` rather than left to be
 * discovered: cycling through clashes one at a time, zooming to each, and keeping
 * a list that survives the command.
 *
 * **Nothing is modified.** No operand is consumed, nothing is erased, and the
 * clash solids are SNAPSHOTS with no inputs — a check that quietly rebuilt the
 * model would not be a check. That also means a clash solid does not follow its
 * bodies when they move: it is the answer to a question asked at a moment, and
 * the honest thing for it to do when the model changes is to be stale and
 * deletable rather than to silently re-form somewhere else.
 */

/** The layer clash solids are drawn on. */
export const CLASH_LAYER = "INTERFERENCE";

/**
 * Is this a clash solid from an earlier check?
 *
 * It has to be asked, because a clash solid is by construction the volume INSIDE
 * both bodies it came from — so a second run finds it clashing with each of them,
 * reports two new interferences for every old one, and draws snapshots of the
 * snapshots. Found by driving the command twice, which is the only way it was
 * ever going to show up: every unit test starts with an empty drawing.
 *
 * The layer is the marker, and deliberately so rather than a hidden flag: it is
 * the thing a drafter can see, move things off, and delete. A body they have
 * moved onto that layer themselves is excluded too, which is the right reading of
 * having put it there.
 */
export const isClashSnapshot = (e: { layerId: string }): boolean =>
  // Case-insensitively, because that is how every other layer lookup in the app
  // compares names (§2.1's LAYER finds `walls` when the layer is `Walls`), and a
  // rule that held for one spelling and not the other would be a trap.
  e.layerId.trim().toLowerCase() === CLASH_LAYER.toLowerCase();

/** Gather solids, reporting what was skipped and why. */
async function getSolids(
  ctx: CommandContext,
  prompt: string,
  /** §4.1's noun-verb, for the FIRST set only — see the caller. */
  useExisting = false,
): Promise<SolidEntity[]> {
  const sel = await ctx.getSelection({ prompt, useExisting });
  if (sel.kind !== "selection" || !sel.ids.length) return [];

  const solids: SolidEntity[] = [];
  const refused = new Map<string, number>();
  for (const id of sel.ids) {
    const e = ctx.drawing.get(id);
    if (!e) continue;
    const why = isClashSnapshot(e)
      ? t("interfere.use.clashSnapshot")
      : operandRefusal(e);
    if (why) refused.set(why, (refused.get(why) ?? 0) + 1);
    else solids.push(e as SolidEntity);
  }
  for (const [why, n] of refused) {
    ctx.echo(tPlural("solid.echo.skipped", n, { why }), "error");
  }
  return solids;
}

/**
 * What to call a body in a clash list — its kind in the drafter's words
 * (`solidKindName`), then its id. ⚠ It was the kind id (`boolean 12`), in
 * English in every language.
 */
export const clashName = (s: SolidEntity): string => `${solidKindName(solidKindTermOf(s.primitive))} ${s.id}`;

/** A number a drafter can read, rather than sixteen digits of float. */
const fmt = (v: number): string =>
  v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toPrecision(2);

export const interfereCommand: CommandDef = {
  id: "draw3d.interfere",
  title: "Interfere",
  aliases: ["interfere", "interf"],

  async run(ctx) {
    // The FIRST set takes a preselection (§4.1: "every modify command"); the
    // second must still be asked, or a preselection would answer both prompts
    // with the same bodies and the check would compare the model with itself.
    const first = await getSolids(ctx, t("interfere.prompt.firstSet"), true);
    if (!first.length) return;

    // **The second set is optional, and the difference is not a convenience.**
    // With one set every pair is checked, which is what "does this model clash
    // with itself" means. With two, only across the sets — so a drafter can ask
    // whether the services hit the structure without being told that the
    // structure hits itself at every joint, which is true and is not a clash.
    const second = await getSolids(ctx, t("interfere.prompt.secondSet"));

    const all = [...first, ...second.filter((s) => !first.some((f) => f.id === s.id))];
    if (all.length < 2) {
      ctx.echo(t("interfere.refuse.needsTwo"), "error");
      return;
    }

    try {
      await loadKernel();
    } catch {
      ctx.echo(t("interfere.refuse.kernelUnavailable"), "error");
      return;
    }

    // Framed on the first body for the single-precision reason every other
    // operation here is framed on one: a model at survey coordinates would lose
    // a tenth of a unit to rounding before the intersection began, and a clash
    // measured in tenths is exactly what this command exists to find.
    const origin = { x: all[0].at.x, y: all[0].at.y, z: all[0].elevation ?? 0 };
    const found = interferences(
      all.map((s) => solidFacesOf(s)),
      origin,
      second.length ? first.length : all.length,
      !second.length,
    );
    if ("refused" in found) {
      ctx.echo(t("interfere.echo.nothingChecked", { reason: found.refused }), "error");
      return;
    }

    const pairs = second.length
      ? t("interfere.use.against", { first: first.length, second: all.length - first.length })
      : t("interfere.use.solids", { count: all.length });
    if (!found.length) {
      ctx.echo(t("interfere.echo.none", { pairs }));
      return;
    }

    for (const c of found) {
      ctx.echo(t("interfere.echo.pair", { a: clashName(all[c.a]), b: clashName(all[c.b]), volume: fmt(c.volume) }));
    }
    ctx.echo(
      tPlural("interfere.echo.found", found.length, { pairs }),
      "error",
    );

    const ask = await ctx.getString({
      prompt: t("interfere.prompt.createSolids"),
      keywords: ["Yes", "No"],
      defaultValue: "No",
      validate: (v) => (/^(y|yes|n|no)?$/i.test(v.trim()) ? null : t("confirm.validate.yesOrNo")),
    });
    // ⚠ BOTH shapes — an empty Enter still returns `defaultValue` as a string.
    if (ask.kind === "cancelled") return;
    if (!/^y/i.test((ask.kind === "keyword" ? ask.keyword : ask.value).trim())) return;

    // A no-op when the layer already exists, so running the command twice does
    // not disturb a layer the drafter has since turned off or recoloured.
    ctx.drawing.addLayer(clashLayer());
    // ⚠ PLACED: each body is where the two solids overlap, in the world. Stamped
    // as new, it rose to ELEV and took the tilted UCS's normal
    // (fix/066-tilted-ucs-solids).
    ctx.commit(found.map((c) => clashSolid(ctx, c, origin)), "Interfere", "placed");
    ctx.echo(
      tPlural("interfere.echo.drawn", found.length, { layer: CLASH_LAYER }),
    );
  },
};

/**
 * One clash as a solid.
 *
 * A boolean primitive with **no operands**, which is what makes it a snapshot:
 * §3.10 registers an edge per operand id, so an empty list is a body with no
 * inputs that nothing can dirty. It keeps the mesh it was made with, which is
 * exactly the semantics a recorded clash wants — and it costs no new primitive
 * kind, so none of §16.10's exhaustive switches had to learn about it.
 */
function clashSolid(ctx: CommandContext, c: Clash, origin: { x: number; y: number; z: number }): Entity {
  return {
    id: ctx.nextId(),
    type: "solid",
    layerId: CLASH_LAYER,
    ...DEFAULT_APPEARANCE,
    at: { x: origin.x, y: origin.y },
    elevation: origin.z === 0 ? undefined : origin.z,
    rotation: 0,
    primitive: {
      kind: "boolean",
      op: "intersect",
      operandIds: [],
      targets: 1,
      mesh: c.mesh,
      plan: c.plan,
    },
  };
}

/**
 * The layer clashes are drawn on.
 *
 * Red, which is the one colour convention in coordination work: a clash is a
 * problem, and it should read as one at a glance in a model full of grey.
 * §16.14's "layer and color come from settings" applies here as it does to
 * FLATSHOT's layers, and there is still no settings surface for it (§11.1).
 */
function clashLayer(): Layer {
  return {
    id: CLASH_LAYER,
    name: CLASH_LAYER,
    color: "#ff3b30",
    lineweight: 0.25,
    linetype: "Continuous",
    on: true,
    frozen: false,
    locked: false,
    plot: true,
  };
}
