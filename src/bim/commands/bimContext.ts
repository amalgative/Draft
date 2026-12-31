import { t } from "../../i18n/t";
import type { CommandContext } from "../../commands/types";
import type { Category } from "../element/category";
import type { ElementModel } from "../element/model";
import type { ParameterDef } from "../element/parameter";
import { syncEmitted, type SyncResult } from "../element/sync";
import { refreshAssociativeBimDependents } from "../ops/liveAssociativeSync";
import { getBimState, type BimDocumentState } from "../state/bimDocumentStore";

/** Return the active drawing's `BimDocumentState`, or report refusal if this is not a `.ambd` model. */
export function requireBimState(ctx: CommandContext): BimDocumentState | null {
  const state = getBimState(ctx.drawing);
  if (state) return state;
  ctx.echo(t("bim.refuse.notBimDocument", { command: "NEWBIM" }), "error");
  return null;
}

/** Echo a BIM refusal or error report received from the model layer. */
export function echoBimRefusal(ctx: CommandContext, reason: string): void {
  ctx.echo(reason, "error");
}

/** Sync model geometry into the drawing and echo any solver reports. */
export function finishBimSync(
  ctx: CommandContext,
  state: BimDocumentState,
  label: string,
): SyncResult {
  const sync = syncEmitted(ctx.drawing, state.model, label);
  refreshAssociativeBimDependents(state.model, ctx.drawing);
  for (const r of sync.reports) echoBimRefusal(ctx, r.reason);
  return sync;
}

/** Find or create a category's default element type on demand. */
export function ensureDefaultElementType(
  model: ElementModel,
  category: Category,
  defaultName: string,
  parameters: readonly ParameterDef[],
  values: Record<string, number | string | boolean>,
): string {
  const existing = model
    .types()
    .find((ty) => ty.category === category && ty.name === defaultName);
  if (existing) return existing.id;
  const anyCat = model.types().find((ty) => ty.category === category);
  if (anyCat) return anyCat.id;
  const id = model.mint();
  model.addType({
    id,
    category,
    name: defaultName,
    parameters: [...parameters],
    values: { ...values },
  });
  return id;
}

/** First level in the active view or lowest model level; reports refusal if none exists. */
export function requireBimLevel(
  ctx: CommandContext,
  model: ElementModel,
): ReturnType<ElementModel["activeLevel"]> {
  const level = model.activeLevel();
  if (level) return level;
  ctx.echo(t("bim.refuse.noLevel", { command: "LEVEL" }), "error");
  return undefined;
}
