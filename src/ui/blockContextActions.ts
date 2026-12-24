/**
 * Shared CAD Block & Parametric Component selection context actions.
 *
 * Used by both 2D (`DrawingView`) and 3D (`View3D`) right-click menus, as well as
 * `PropertiesPanel`, so Edit Definition / Explode / Reset Parameters share one path.
 */

import { t } from "../i18n/t";
import type { Drawing } from "../engine/scene/drawing";
import type { BlockRefEntity } from "../engine/scene/entity";
import { whyNotEditable } from "../engine/scene/blockEdit";
import { historyFor } from "../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import { registry } from "../commands/registry";
import type { CommandSession } from "../commands/session";
import { preselectBlockToEdit } from "../commands/block/blockEditCommands";
import { documentKindOf } from "../state/documents";

export interface BlockSelectionContextAction {
  readonly label: string;
  readonly separatorBefore?: boolean;
  readonly onClick: () => void;
}

/** Clear per-instance parameter overrides on a `blockref` as one undoable step. */
export function resetBlockRefParams(drawing: Drawing, entityId: string): boolean {
  const ent = drawing.get(entityId);
  if (!ent || ent.type !== "blockref" || !ent.params || Object.keys(ent.params).length === 0) {
    return false;
  }
  const { params: _drop, ...rest } = ent;
  void _drop;
  historyFor(drawing).execute(
    new ModifyEntitiesCommand(drawing, [ent], [rest as BlockRefEntity], "ResetParams"),
  );
  return true;
}

/** Return contextual block/component actions when exactly one `blockref` is selected on a CAD drawing. */
export function getBlockSelectionContextActions(
  drawing: Drawing,
  session: CommandSession,
): BlockSelectionContextAction[] {
  if (documentKindOf(drawing) === "ambd" || drawing.selected.size !== 1) return [];
  const onlyId = drawing.selected.values().next().value;
  if (!onlyId) return [];
  const ent = drawing.get(onlyId);
  if (!ent || ent.type !== "blockref") return [];
  const def = drawing.block(ent.definitionId);
  if (!def) return [];

  const refusal = whyNotEditable(def);
  const actions: BlockSelectionContextAction[] = [];

  if (!refusal) {
    actions.push({
      label: t("blockEdit.ctx.edit", { name: def.name }),
      separatorBefore: true,
      onClick: () => {
        const cmd = registry.get("block.edit");
        if (!cmd) return;
        preselectBlockToEdit(def.name);
        void session.run(cmd).catch(() => {});
      },
    });
  }

  actions.push({
    label: t("blockEdit.ctx.explode"),
    separatorBefore: Boolean(refusal),
    onClick: () => {
      const cmd = registry.get("block.explode");
      if (cmd) void session.run(cmd).catch(() => {});
    },
  });

  if (ent.params && Object.keys(ent.params).length > 0) {
    actions.push({
      label: t("blockEdit.ctx.resetParams"),
      onClick: () => {
        resetBlockRefParams(drawing, ent.id);
      },
    });
  }

  return actions;
}
