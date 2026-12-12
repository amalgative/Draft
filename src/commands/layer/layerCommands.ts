import {
  findLayerNamed,
  layerDeleteRefusal,
  newLayer,
  newLayerRefusal,
  wouldCycle,
} from "../../engine/scene/layer";
import {
  AddLayerCommand,
  AssignLayerCommand,
  DeleteLayerCommand,
  SetActiveLayerCommand,
  UpdateLayerCommand,
} from "../../engine/commands/layerCommands";
import { t, tPlural } from "../../i18n/t";
import { gridRow, gridWidths } from "../format";
import type { Layer } from "../../engine/scene/layer";
import { bus } from "../../ipc/bus";
import type { StringKey } from "../../i18n/catalog";
import type { CommandContext, CommandDef } from "../types";

/** This command's own lookup, over the drawing it was handed. */
const findLayer = (ctx: CommandContext, name: string): Layer | undefined =>
  findLayerNamed(ctx.drawing.layers(), name);

/**
 * LAYER and friends (spec.md §7.1).
 *
 * Layer NAMES are the identity, as in CAD — the id and the name are the same
 * string, so renaming is a migration rather than a field edit. **RENAME does it**
 * (`renameCommand.ts`, §14 gap 12) and the Layers panel offers it on right-click.
 *
 * ⚠ The docstring here used to say renaming "belongs with the panel once there is
 * a rename affordance to hang it on" — a condition that had been met for some
 * time. **A note describing a missing thing does not notice when the thing
 * arrives**, which is the fourth time this project has found a comment outliving
 * its own subject.
 *
 * ⚠ **The lookup, the new-layer shape and the delete rules all live in
 * `layer.ts`** now, because the panel does the same three things and a second
 * copy of any of them is a second answer. That was not hypothetical: the delete
 * rules were already written twice and disagreed.
 */

/** Prompt for an existing layer by name. */
async function pickLayer(
  ctx: CommandContext,
  promptKey: StringKey,
): Promise<Layer | null> {
  const res = await ctx.getString({
    prompt: t(promptKey),
    defaultValue: ctx.drawing.layer(ctx.drawing.activeLayer)?.name,
    validate: (v) =>
      findLayer(ctx, v) ? null : t("layer.refuse.noSuchLayer", { name: v.trim() }),
  });
  if (res.kind !== "string") return null;
  return findLayer(ctx, res.value) ?? null;
}

export const layerCommand: CommandDef = {
  id: "layer.manage",
  title: "Layer",
  aliases: ["layer", "la"],

  async run(ctx) {
    listLayers(ctx);

    for (;;) {
      const res = await ctx.getString({
        prompt: t("layer.prompt.option"),
        keywords: [
          "New",
          "Set",
          "Color",
          "ON",
          "OFf",
          "LOck",
          "Unlock",
          "Freeze",
          "Thaw",
          "PArent",
          "Delete",
          "List",
        ],
      });
      if (res.kind === "cancelled") return;
      if (res.kind !== "keyword") {
        // Bare text is treated as "make this layer current", which is what people
        // actually want most of the time.
        const l = findLayer(ctx, res.value);
        if (!l) {
          ctx.echo(t("layer.refuse.noSuchLayer", { name: res.value.trim() }), "error");
          continue;
        }
        ctx.history.execute(new SetActiveLayerCommand(ctx.drawing, l.id));
        ctx.echo(t("layer.echo.nowCurrent", { name: l.name }));
        continue;
      }

      switch (res.keyword) {
        case "New": {
          const name = await ctx.getString({
            prompt: t("layer.prompt.newName"),
            validate: (v) => newLayerRefusal(ctx.drawing.layers(), v),
          });
          if (name.kind !== "string") break;
          const layer = newLayer(name.value.trim());
          ctx.history.execute(new AddLayerCommand(ctx.drawing, layer));
          ctx.echo(t("layer.echo.created", { name: layer.name }));
          break;
        }

        case "Set": {
          const l = await pickLayer(ctx, "layer.pick.makeCurrent");
          if (!l) break;
          if (l.frozen) {
            // Drawing onto a frozen layer would put geometry somewhere invisible.
            ctx.echo(t("layer.refuse.frozenCannotBeCurrent", { name: l.name }), "error");
            break;
          }
          ctx.history.execute(new SetActiveLayerCommand(ctx.drawing, l.id));
          ctx.echo(t("layer.echo.nowCurrent", { name: l.name }));
          break;
        }

        case "PArent": {
          // §7.1's NESTED LAYERS. A parent hides, freezes and locks its
          // children; `None` lifts a layer back to the top level.
          const l = await pickLayer(ctx, "layer.pick.child");
          if (!l) break;
          const current = l.parent ?? "None";
          const res2 = await ctx.getString({
            // ⚠ `None` is a typed KEYWORD and the default may be it, so it is
            // substituted and stays retypeable verbatim (§8.1).
            prompt: t("layer.prompt.parent", { none: "None", current }),
            keywords: ["None"],
            defaultValue: current,
            validate: (v) => {
              const typed = v.trim();
              if (typed.toLowerCase() === "none") return null;
              const p = findLayer(ctx, typed);
              if (!p) return t("layer.refuse.noSuchLayer", { name: typed });
              // ⚠ Refused BEFORE the edit, because afterwards the walk is the
              // thing that hangs. `layerChain`'s depth cap catches a cycle that
              // arrives in a FILE; this stops one being made here, and the two
              // are different jobs.
              if (wouldCycle(l.id, p.id, (id) => ctx.drawing.layer(id))) {
                return typed === l.name
                  ? t("layer.refuse.ownParent")
                  : t("layer.refuse.parentLoop", { parent: p.name, child: l.name });
              }
              return null;
            },
          });
          if (res2.kind === "cancelled") break;
          const typed = (res2.kind === "keyword" ? res2.keyword : res2.value).trim();
          if (typed.toLowerCase() === "none") {
            ctx.history.execute(
              new UpdateLayerCommand(ctx.drawing, l.id, { parent: undefined }, "Layer parent"),
            );
            ctx.echo(t("layer.echo.topLevel", { name: l.name }));
            break;
          }
          const parent = findLayer(ctx, typed)!;
          ctx.history.execute(
            new UpdateLayerCommand(ctx.drawing, l.id, { parent: parent.id }, "Layer parent"),
          );
          ctx.echo(t("layer.echo.nowUnder", { name: l.name, parent: parent.name }));
          break;
        }

        case "Color": {
          const l = await pickLayer(ctx, "layer.pick.recolour");
          if (!l) break;
          const colour = await ctx.getString({
            prompt: t("layer.prompt.color", { current: l.color }),
            defaultValue: l.color,
            validate: (v) => (isColour(v.trim()) ? null : t("layer.validate.color")),
          });
          if (colour.kind !== "string") break;
          ctx.history.execute(
            new UpdateLayerCommand(ctx.drawing, l.id, { color: colour.value.trim() }, "Layer color"),
          );
          bus.emit("theme:changed", undefined);
          break;
        }

        case "Delete": {
          const l = await pickLayer(ctx, "layer.pick.delete");
          if (!l) break;
          // Probed first so the REASON can be reported. `deleteLayer` refuses on
          // the same rule, but `DeleteLayerCommand` discards what it returns —
          // executing blind would push an undo step for nothing and say so to
          // nobody.
          const probe = layerDeleteRefusal(ctx.drawing, l.id);
          if (probe) {
            // ⚠ `{reason}` comes from `layerDeleteRefusal` in
            // `engine/commands/layerCommands.ts` — already keyed there.
            ctx.echo(t("layer.refuse.cannotDelete", { name: l.name, reason: probe }), "error");
            break;
          }
          ctx.history.execute(new DeleteLayerCommand(ctx.drawing, l.id));
          ctx.echo(t("layer.echo.deleted", { name: l.name }));
          break;
        }

        case "List":
          listLayers(ctx);
          break;

        default: {
          // The remaining keywords are all single-field state toggles.
          const patch = statePatch(res.keyword);
          if (!patch) break;
          // ⚠⚠ **`res.keyword.toLowerCase()` was a TYPED keyword being lowered
          // into prose** — the shape `HATCHEDIT` had. It works only while the
          // two spellings coincide, which translating ends. The verb is its own
          // key now, and `ON`/`OFf`/`Freeze` stay what a drafter types.
          const l = await pickLayer(ctx, stateVerbKey(res.keyword));
          if (!l) break;
          if (patch.frozen === true && l.id === ctx.drawing.activeLayer) {
            ctx.echo(t("layer.refuse.freezeCurrent"), "error");
            break;
          }
          ctx.history.execute(
            new UpdateLayerCommand(ctx.drawing, l.id, patch, `Layer ${res.keyword}`),
          );
          break;
        }
      }
    }
  },
};

/**
 * The prompt a state keyword asks with — an INFINITIVE, so French can put it
 * after *à* without agreeing anything.
 */
function stateVerbKey(keyword: string): StringKey {
  switch (keyword) {
    case "ON":
      return "layer.pick.turnOn";
    case "OFf":
      return "layer.pick.turnOff";
    case "LOck":
      return "layer.pick.lock";
    case "Unlock":
      return "layer.pick.unlock";
    case "Freeze":
      return "layer.pick.freeze";
    default:
      return "layer.pick.thaw";
  }
}

/**
 * One row of `LAYER`'s table.
 *
 * ⚠ Named `…Message` for the ECHO INVENTORY's one allowance — a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself. Here that is simply TRUE: every cell above is a `t(…)` or drawing
 * data, and `gridRow` only pads them.
 *
 * ⚠⚠ **Not the same thing as renaming a function that ACTS.** `commands/layout`
 * refused to rename `setSpace` for this, because that one mutates the drawing
 * and returning a message is its side job. Naming a formatter a formatter is a
 * description; naming a mutator a message would have been a lie told to a regex.
 */
const layerRowMessage = (cells: readonly string[], width: readonly number[]): string =>
  gridRow(cells, width);

/** Map a state keyword to the field it sets. */
function statePatch(keyword: string): Partial<Omit<Layer, "id">> | null {
  switch (keyword) {
    case "ON":
      return { on: true };
    case "OFf":
      return { on: false };
    case "LOck":
      return { locked: true };
    case "Unlock":
      return { locked: false };
    case "Freeze":
      return { frozen: true };
    case "Thaw":
      return { frozen: false };
    default:
      return null;
  }
}

/**
 * The layer table.
 *
 * ⚠⚠ **The column widths are MEASURED, and the hand-spaced version was broken in
 * English before any translation touched it.** The header was one literal with
 * typed spaces — `"Name            State           Color    Objects"` — and the
 * rows used `padEnd(15)`, `padEnd(15)`, `padEnd(9)`. Two places holding one set
 * of widths, and:
 *
 * > **A layer that is off, frozen, locked and no-plot renders
 * > `off,frozen,locked,no-plot` — 25 characters into a 15-wide column.**
 * > `padEnd` is a no-op past its width, so every column to the right shifted and
 * > the table lost its shape. Reachable today, in English, with no language
 * > setting involved.
 *
 * ⚠ Translation only made it certain rather than likely: *verrouillé* is ten
 * characters where *locked* is six, and *État* is four where *State* is five, so
 * no fixed number can be right for every language.
 *
 * ⚠ Measuring the content and the header together fixes both at once, and there
 * is now ONE source for each width instead of two that must agree.
 */
function listLayers(ctx: CommandContext): void {
  const usage = ctx.drawing.layerUsage();
  const active = ctx.drawing.activeLayer;
  const rows = ctx.drawing.layers().map((l) => {
    const flags = [
      l.id === active ? t("layer.flag.current") : "",
      l.on ? "" : t("layer.flag.off"),
      l.frozen ? t("layer.flag.frozen") : "",
      l.locked ? t("layer.flag.locked") : "",
      l.plot ? "" : t("layer.flag.noplot"),
    ]
      .filter(Boolean)
      .join(",");
    return [l.name, flags || t("layer.flag.none"), l.color, String(usage.get(l.id) ?? 0)];
  });
  const head = [
    t("layer.col.name"),
    t("layer.col.state"),
    t("layer.col.color"),
    t("layer.col.objects"),
  ];
  // ⚠ Header measured WITH the rows: a translated header longer than every value
  // in its column still has to fit. `format.ts` owns the arithmetic now, because
  // this was about to be the third copy of it.
  const width = gridWidths([head, ...rows]);
  ctx.echo(layerRowMessage(head, width));
  for (const r of rows) ctx.echo(layerRowMessage(r, width));
}

/** Is this a colour the canvas will accept? Validated by asking the platform. */
function isColour(value: string): boolean {
  if (!value) return false;
  if (typeof document === "undefined") return /^#[0-9a-f]{3,8}$/i.test(value);
  // Cheapest reliable check: hand it to the CSS parser and see if it sticks.
  const probe = document.createElement("span");
  probe.style.color = "";
  probe.style.color = value;
  return probe.style.color !== "";
}

/**
 * CHLAYER — move the selection onto a layer.
 *
 * Not in other CAD programs by that name (it is the Properties palette or LAYMCUR
 * there), but moving a selection between layers is common enough to deserve a
 * command rather than waiting for the properties UI.
 */
export const changeLayerCommand: CommandDef = {
  id: "layer.assign",
  title: "Change Layer",
  aliases: ["chlayer", "laymch"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("layer.prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const l = await pickLayer(ctx, "layer.pick.destination");
    if (!l) return;

    const movable = sel.ids.filter((id) => {
      const e = ctx.drawing.get(id);
      return e ? ctx.drawing.selectable(e) : false;
    });
    if (!movable.length) {
      ctx.echo(t("layer.refuse.nothingMovable"), "error");
      return;
    }
    ctx.history.execute(new AssignLayerCommand(ctx.drawing, movable, l.id));
    ctx.drawing.clearSelection();
    // ⚠ `object(s)` was a plural hack that only ever worked in English, and not
    // even there: it reads "1 object(s)". `tPlural` picks the form per language.
    ctx.echo(tPlural("layer.moved", movable.length, { layer: l.name }));
  },
};
