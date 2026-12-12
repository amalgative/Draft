import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { CommandContext } from "../types";
import type { Entity } from "../../engine/scene/entity";
import { displayHandle, distanceToSegment } from "../../engine/scene/entity";
import type { TableRecord } from "../../engine/version/versionLog";
import { resolve, resolveTable, type Merge, type TableMerge } from "../../engine/version/merge";
import {
  GHOST_TOLERANCE,
  previewContext,
  previewPaths,
} from "../../engine/render/previewGeometry";
import type { PlotContext } from "../../engine/export/plotGeometry";
import { tableKindNoun, tableRowLabel } from "./drawDiff";

/**
 * §18.4 — **a conflict is shown as geometry, and resolved by pointing at it.**
 *
 * > *"No hunks, no markers, no text. A conflicted merge leaves the drawing in a
 * > state where the conflicting entities are SELECTED, each drawn twice — mine, and
 * > theirs as a ghost — and resolving one is picking the version you want. The
 * > drafter is looking at a drawing, which is the only medium in which 'which of
 * > these two walls is right' is answerable."*
 *
 * ⚠⚠ **MINE is already on screen; only THEIRS is ghosted.** "Each drawn twice" is
 * satisfied by the drawing plus the ghost, not by drawing both as ghosts — a
 * conflicted merge has not been applied, so what the drafter is looking at IS their
 * own version. Ghosting both would put two previews over an unchanged drawing and
 * make the real geometry the odd one out.
 *
 * ⚠⚠ **Abandoning cancels the whole merge**, which §18.4 asks for in its own
 * sentence: *"the drawing is not left half-merged if it is abandoned"*. Escape at
 * any conflict returns `null` and NOTHING is applied — not the conflicts already
 * settled, not the clean half. That is why this returns a resolved merge rather than
 * applying as it goes.
 *
 * ⚠ **A pick resolves to the NEARER version, which is what pointing means.** The
 * keywords are there because a wall moved two millimetres cannot be pointed at
 * usefully, and because a delete conflict has only one thing on screen to point at.
 */

/**
 * Distance from a point to an entity's drawn geometry, or Infinity if it has none.
 *
 * ⛔⛔ **Through the PREVIEW seam, because the THEIRS ghost above now draws a
 * table and this decides whether it can be pointed at.** While both read
 * `flatten`, a conflicting table was invisible AND unpickable — unhelpful, but
 * consistent. Fixing only the ghost would have left a drafter **seeing a table
 * they cannot point at**, which reads as a broken pick rather than as a feature
 * with a keyword fallback. *A fix that makes something visible inherits the duty
 * to make it pointable.*
 *
 * ⚠ **File-local, and used at exactly one site** — `chooseMine` below. The shared
 * pick machinery is `entity.ts`'s and is untouched by this, which is what makes
 * the change safe to make here rather than a change to what pointing means.
 */
function distanceTo(
  e: Entity | undefined,
  p: { x: number; y: number },
  ctx: PlotContext,
): number {
  if (!e) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (const span of previewPaths(e, GHOST_TOLERANCE, ctx)) {
    for (let i = 1; i < span.length; i++) {
      best = Math.min(best, distanceToSegment(p, span[i - 1], span[i]));
    }
    // A one-point span is a marker: measure to the point itself.
    if (span.length === 1) best = Math.min(best, Math.hypot(span[0].x - p.x, span[0].y - p.y));
  }
  return best;
}

function describe(e: Entity | undefined, other: Entity | undefined): string {
  // ⚠⚠ This local was called `t` and SHADOWED the translator — the same defect
  // driving found on 2026-08-21, where a shadowed `t` made the correct call
  // impossible to write. `noShadowedT.test.ts` could not see it, because it only
  // scans files that already IMPORT `t` and this one did not until now. That
  // scoping is right — it fires exactly when the shadow starts to matter.
  const type = e?.type ?? other?.type;
  const noun = type ? entityTypeName(type) : t("diff.type.unknown");
  return e ? noun : t("conflict.describe.erased", { what: noun });
}

/**
 * Walk a conflicted merge with the drafter, drawing each disagreement.
 *
 * Returns the settled merge, or `null` if the drafter abandoned it — in which case
 * the caller must apply nothing at all.
 */
export async function resolveConflicts(
  ctx: CommandContext,
  merge: { entities: Merge; tables: TableMerge },
): Promise<{ entities: Merge; tables: TableMerge } | null> {
  let entities = merge.entities;
  let tables = merge.tables;

  const total = entities.conflicts.length + tables.conflicts.length;
  if (!total) return { entities, tables };
  ctx.echo(tPlural("conflict.echo.header", total));

  let n = 0;
  // ⚠ A copy, because `resolve` returns a new merge each time and the list it walks
  // must not shorten underneath it.
  for (const c of [...entities.conflicts]) {
    n++;
    /**
     * §18.4's *"the conflicting entities are SELECTED"*. It is not decoration: the
     * drafter has to know WHICH wall is being asked about before the question means
     * anything, and on a busy drawing a ghost alone does not say that.
     */
    if (c.mine) ctx.drawing.setSelection([c.id]);
    else ctx.drawing.clearSelection();

    /*
     * ⚠⚠ **The same conflict can be asked TWICE**, and only for the case below —
     * a point that cannot distinguish the two sides. `n` is not incremented again,
     * so the drafter is re-asked "3 of 7" rather than advanced past it.
     */
    for (;;) {
    const answer = await ctx.getPoint({
      // ⚠ Branch on the KEY, not on the call.
      prompt: t(
        c.kind === "delete" ? "conflict.prompt.entityDeleted" : "conflict.prompt.entityChanged",
        {
          n,
          total,
          what: describe(c.mine, c.theirs),
          handle: displayHandle(c.id, ctx.drawing.author),
          properties: c.properties?.join(", ") ?? "",
        },
      ),
      keywords: ["Mine", "Theirs"],
      // ⚠ THEIRS is the ghost. Mine is the drawing.
      onPreview: (_p, ghost) => {
        if (!c.theirs) return;
          // ⚠⚠ THEIRS is the only place their version is visible. Through
          // `flatten` a conflicting TABLE ghosted nothing, so the drafter was
          // asked to choose between a drawing they can see and a blank.
          const pctx = previewContext(ctx.drawing, GHOST_TOLERANCE);
          for (const span of previewPaths(c.theirs, GHOST_TOLERANCE, pctx)) {
            ghost.polyline(span);
          }
      },
    });

    if (answer.kind === "keyword") {
      entities = resolve(entities, c.id, answer.keyword === "Mine" ? (c.mine ?? null) : (c.theirs ?? null));
      // ⚠⚠ `break`, NOT `continue` — this sits inside the re-ask loop now, and a
      // `continue` here re-asks the SAME conflict forever. Adding a loop changes
      // the meaning of every `continue` already inside it, which is how four
      // passing tests started hanging at once.
      break;
    }
    if (answer.kind !== "point") {
      // Escape, or the command was interrupted. §18.4: nothing is half-merged.
      ctx.drawing.clearSelection();
      return null;
    }
    // Pointing: whichever version is nearer what was picked. A side that is ABSENT
    // is infinitely far, so a delete conflict resolves to the side that exists
    // unless the drafter answers with a keyword — which is the honest reading of
    // "point at the one you want" when one of them is not there to point at.
      /**
       * ## ⛔⛔ A POINT THAT CANNOT TELL THE TWO APART IS NOT AN ANSWER
       *
       * `<=` resolved a tie to MINE, silently, and nobody had decided that — the
       * note here said as much, and said it was raised with the PM. **Decided
       * 2026-09-17: ask again rather than guess.**
       *
       * ⚠ Reachable only when BOTH sides are infinitely far, which means a
       * conflict between two entities the preview declines to draw — a POINT or an
       * XLINE. The drafter pointed somewhere and neither version is anywhere near
       * it, so the click carries **no information about which they want**.
       * Resolving to either side is a guess wearing the costume of a choice, and a
       * wrong merge is silent and permanent.
       *
       * ▶ So the prompt repeats, and its `Mine` / `Theirs` keywords — which it has
       * always offered — are the way through. ⚠ It cannot loop without the
       * drafter: Escape still returns null and merges nothing, which is §18.4's
       * rule that nothing is half-merged.
       */
      const pctx = previewContext(ctx.drawing, GHOST_TOLERANCE);
      const dMine = distanceTo(c.mine, answer.point, pctx);
      const dTheirs = distanceTo(c.theirs, answer.point, pctx);
      if (!Number.isFinite(dMine) && !Number.isFinite(dTheirs)) {
        ctx.echo(t("conflict.echo.pointCannotTell"));
        continue;
      }
      const chooseMine = dMine <= dTheirs;
    entities = resolve(entities, c.id, chooseMine ? (c.mine ?? null) : (c.theirs ?? null));
    break;
    }
  }

  /**
   * ⚠ **A NAME-TABLE conflict is asked, not pointed at, and that is not a shortcut.**
   * §18.4's medium is geometry, and a layer has none of its own — two drafters who
   * set `WALLS` to different colours are disagreeing about something with no place on
   * the drawing to click. Pointing at an entity that HAPPENS to be on the layer would
   * be a guess dressed as a pick. So the question is asked in words, which is what it
   * actually is.
   */
  for (const c of [...tables.conflicts]) {
    n++;
    const answer = await ctx.getString({
      prompt: t(c.properties?.length ? "conflict.prompt.tableChanged" : "conflict.prompt.tablePlain", {
        n,
        total,
        // ⚠ The NOUN, not the stored token (`textStyle` reached the screen), and a
        // material's NAME rather than `c.name`, which for a material is its id.
        kind: tableKindNoun(c.kind),
        name: tableRowLabel(
          (c.mine ?? c.theirs ?? c.base) ?? { kind: c.kind, name: c.name, value: {} },
          ctx.drawing.materials(),
        ),
        properties: c.properties?.join(", ") ?? "",
      }),
      keywords: ["Mine", "Theirs"],
      defaultValue: "Mine",
    });
    if (answer.kind !== "string" && answer.kind !== "keyword") {
      ctx.drawing.clearSelection();
      return null;
    }
    // ⚠ Lower-cased on BOTH branches. A keyword comes back capitalised as it was
    // offered — `"Theirs"` — and comparing it against a lower-case prefix silently
    // took `mine` every time, which reads as a working prompt that ignores the answer.
    const word = (answer.kind === "keyword" ? answer.keyword : answer.value).trim().toLowerCase();
    const mine: TableRecord | null = c.mine ?? null;
    const theirs: TableRecord | null = c.theirs ?? null;
    tables = resolveTable(tables, c.kind, c.name, word.startsWith("t") ? theirs : mine);
  }

  ctx.drawing.clearSelection();
  return { entities, tables };
}
