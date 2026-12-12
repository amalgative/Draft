import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { Entity } from "../../engine/scene/entity";
import { displayHandle } from "../../engine/scene/entity";
import {
  GHOST_TOLERANCE,
  previewPaths,
} from "../../engine/render/previewGeometry";
import type { PlotContext } from "../../engine/export/plotGeometry";
import type { GhostBuffer } from "../ghost";
import {
  ID_KEYED,
  tableRowName,
  type EntityChange,
  type TableChange,
  type TableKind,
  type TableRecord,
} from "../../engine/version/versionLog";
import type { StringKey } from "../../i18n/catalog";
import type { Material } from "../../engine/scene/material";
import { materialChoices } from "../../engine/scene/materialEdit";

/**
 * §18.1's DRAWN diff — `plan.md` 7.1c's other half.
 *
 * > *"A DIFF IS DRAWN, NOT LISTED. Added geometry, deleted geometry and both states
 * > of what changed, in the drawing, at the place it happened — because the question
 * > a drafter is asking is 'what moved', and a table of entity handles cannot answer
 * > it."*
 *
 * ⚠⚠ **What is GHOSTED is the state AT THE VERSION; what is in the drawing is now.**
 * That is how "both states of what changed" is satisfied without drawing the same
 * thing twice: the drafter is already looking at the current geometry, so ghosting it
 * as well would put a preview over its own subject and make the pair unreadable. A
 * changed wall shows as its old position ghosted beside where it is.
 *
 * ⚠ **Deleted geometry is the case that ONLY a ghost can show.** It is not in the
 * drawing at all, so without this it is invisible — and "what did I delete since
 * Tuesday" is precisely the question a report of handles cannot answer.
 *
 * ⚠ **Added geometry gets a MARKER, not an outline.** It is already drawn, in full,
 * by the drawing itself; a ghost tracing it would be a second copy of a line that is
 * right there. The marker says *this one is new* and lets the drawing say what it is.
 */
export function drawDiff(
  ghost: GhostBuffer,
  changes: readonly EntityChange[],
  /**
   * ⚠⚠ **A `PlotContext`, so the caller decides how much it knows.** This used
   * `flatten`, which answers what TRIM may cut and therefore returns NOTHING for
   * table, dimension, text, hatch, blockref, array, image, underlay and
   * viewport. Two consequences, and both are this file's own stated purpose
   * failing:
   *
   * ⛔ *"Deleted geometry is the case that ONLY a ghost can show"* — **a deleted
   * TABLE was invisible.** Not in the drawing, not in the ghost, absent from the
   * diff entirely. "What did I delete since Tuesday" could not answer "a table".
   *
   * ⛔ An ADDED table got **no marker**, because `anchorOf` asked `flatten` for a
   * first vertex and received none.
   *
   * ⚠ `versionCommands` passes `previewContext(ctx.drawing)`, so the REAL styles
   * are used — a diff shows entities from another version, and the style tables
   * fall back for an id that no longer exists. A caller holding only a block
   * lookup can pass `lookupContext` and accept default styles.
   */
  ctx: PlotContext,
): void {
  for (const c of changes) {
    if (c.kind === "added") {
      const at = anchorOf(c.after, ctx);
      if (at) ghost.marker(at);
      continue;
    }
    // `removed` and `changed` both have a `before` — the state at the version.
    if (!c.before) continue;
    for (const span of previewPaths(c.before, GHOST_TOLERANCE, ctx)) {
      if (span.length === 1) ghost.marker(span[0]);
      else ghost.polyline(span);
    }
  }
}

/**
 * A point on an entity to hang a marker from.
 *
 * ⚠ The first flattened vertex rather than a centroid: it is on the geometry, which
 * a centroid is not — an added arc's midpoint-of-bounds can sit off the curve
 * entirely, and a marker floating beside the thing it names reads as a third object.
 */
function anchorOf(e: Entity | undefined, ctx: PlotContext): { x: number; y: number } | null {
  if (!e) return null;
  // ⚠ The preview seam, so an added TABLE gets a marker. Its first grid vertex
  // is on the geometry, which is all this needs — and for text or an image,
  // where the seam falls back to the extent box, a box corner is still ON the
  // thing being named rather than floating beside it.
  for (const span of previewPaths(e, GHOST_TOLERANCE, ctx)) {
    if (span.length) return span[0];
  }
  return null;
}

/**
 * "3 added, 1 changed, 2 erased", or the empty case said plainly.
 *
 * ⚠ `named` counts §18.3's TABLE rows (layers, styles, materials…). Without it a
 * step that touched only a table — a material recoloured, a layer frozen — read
 * "No changes." over a drawing that had changed.
 */
export function summarise(changes: readonly EntityChange[], named = 0): string {
  if (!changes.length && !named) return t("diff.summary.none");
  const n = (kind: EntityChange["kind"]) => changes.filter((c) => c.kind === kind).length;
  // ⚠⚠ Each clause is its own tPlural pair, the JOINER is a key, and one wrapper
  // sentence owns the final stop. Whole sentences do not scale to 2³ optional
  // combinations, and this is what `xref.count.*` + `xref.describe.*` settled on.
  const parts: string[] = [];
  if (n("added")) parts.push(tPlural("diff.count.added", n("added")));
  if (n("changed")) parts.push(tPlural("diff.count.changed", n("changed")));
  if (n("removed")) parts.push(tPlural("diff.count.removed", n("removed")));
  if (named) parts.push(tPlural("diff.count.named", named));
  return t("diff.summary.wrap", { parts: parts.join(t("diff.summary.join")) });
}

/**
 * Each table kind's noun, in the drafter's language.
 *
 * ⚠ A `Record` over `TableKind`, so a kind added to the union is a COMPILE error
 * here rather than a raw token on screen — the conflict prompt printed
 * `textStyle` to a French drafter before this existed.
 */
const TABLE_KIND_NOUN: Record<TableKind, StringKey> = {
  layer: "diff.tableKind.layer",
  textStyle: "diff.tableKind.textStyle",
  dimStyle: "diff.tableKind.dimStyle",
  layout: "diff.tableKind.layout",
  block: "diff.tableKind.block",
  pageSetup: "diff.tableKind.pageSetup",
  material: "diff.tableKind.material",
};

export function tableKindNoun(kind: TableKind): string {
  return t(TABLE_KIND_NOUN[kind]);
}

/**
 * The name a drafter knows a table row by.
 *
 * ⚠⚠ **A material's NAME, never its id** — its row is keyed by id
 * (`ID_KEYED`), and the id is a UUID. And names REPEAT (one real model holds
 * five `White`s), so a material still in the table takes the label the
 * Materials and Layers panels give it — `materialChoices`, `White [2]` — when
 * it still carries the name this row does. A row for a material since deleted
 * or renamed has no current label to borrow, and says its own name.
 */
export function tableRowLabel(row: TableRecord, materials: readonly Material[]): string {
  const name = tableRowName(row);
  if (row.kind !== "material") return name;
  const now = materials.find((m) => m.id === row.name);
  if (!now || now.name !== name) return name;
  return materialChoices(materials).find((c) => c.value === row.name)?.label ?? name;
}

/**
 * One line per named-table row that changed — `VDIFF`'s table half.
 *
 * ⚠ **Listed, not drawn, and §18.1 does not object.** "A diff is drawn" is about
 * geometry, where a list of handles cannot say what moved; a material or a layer
 * has no place on the drawing to ghost, so its line IS the answer.
 *
 * ⚠ A MATERIAL rename is a `name` value edit (`ID_KEYED`), so it is said as one —
 * old name to new — rather than as a property called `name`. Every other kind
 * renames by changing its key, and arrives here as a deletion plus an addition.
 */
export function tableDetail(
  changes: readonly TableChange[],
  materials: readonly Material[],
): string[] {
  return changes.slice(0, 20).map((c) => {
    const kind = tableKindNoun(c.kind);
    const row = (c.after ?? c.before)!;
    const name = tableRowLabel(row, materials);
    if (c.change === "added") return t("diff.table.added", { kind, name });
    if (c.change === "removed") return t("diff.table.removed", { kind, name });
    const props = c.properties ?? [];
    if (ID_KEYED.has(c.kind) && props.includes("name") && c.before && c.after) {
      const rest = props.filter((p) => p !== "name");
      const from = tableRowName(c.before);
      return rest.length
        ? t("diff.table.renamedChanged", { kind, from, to: name, properties: rest.join(", ") })
        : t("diff.table.renamed", { kind, from, to: name });
    }
    return t("diff.table.changed", { kind, name, properties: props.join(", ") });
  });
}

/**
 * One line per entity, naming what about it moved.
 *
 * ⚠ **Kept, but behind a keyword.** §18.1 says a diff is drawn and *not* listed, and
 * it is right about why — a table of handles cannot answer "what moved". But the
 * property NAMES it carries are genuinely useful once a drafter has seen WHERE the
 * change is, so this stops being the answer and becomes a follow-up question.
 */
export function detail(changes: readonly EntityChange[], own = ""): string[] {
  return changes.slice(0, 20).map((c) => {
    // ⚠ The drafter's NOUN, not the stored token — `e.type` is "polyline" in
    // every language and this line is read, never matched.
    const type = c.after?.type ?? c.before?.type;
    const what = type ? entityTypeName(type) : t("diff.type.unknown");
    // ⚠ The drawing's OWN tag is dropped — it is the same on every row and says
    // nothing. A peer's is kept, which is the only case where it says anything.
    const shown = displayHandle(c.id, own);
    if (c.kind === "changed")
      return t("diff.detail.changed", {
        type: what,
        handle: shown,
        properties: c.properties?.join(", ") ?? "",
      });
    // ⚠ Branch on the KEY, not on the call.
    return t(c.kind === "added" ? "diff.detail.added" : "diff.detail.removed", {
      type: what,
      handle: shown,
    });
  });
}
