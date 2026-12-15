import { t, tPlural } from "../../i18n/t";
import { effectiveParams, isDerived } from "../../engine/scene/component";
import { RestoreCommand } from "../../engine/commands/restoreCommand";
import { bus } from "../../ipc/bus";
import { tableRowOf } from "../../engine/version/versionLog";
import { isParametricDefinition, type BlockDefinition, type ComponentConfiguration } from "../../engine/scene/block";
import { emptyGraph } from "../../engine/graph/nodeGraph";
import { pt } from "../../engine/geometry/vec";
import type { BlockRefEntity } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";

/**
 * §17.6's NAMED CONFIGURATIONS — `COMPSTATE`.
 *
 * ⚠⚠ **The conventional VISIBILITY STATE and LOOKUP TABLE are one thing here.** A
 * visibility state shows and hides geometry; a lookup table maps a name to a set
 * of parameter values. In a graph they collapse into each other, because
 * geometry is hidden by a `gate` node whose `on` is a parameter — so "no swing"
 * is a configuration that turns a parameter off and "42 inches" is one that
 * turns a number up. **A second mechanism would be a second answer to the same
 * question**, which is §17.1's refusal one level down.
 *
 * ⚠ **ONE command with keywords, and that is the local precedent rather than a
 * reversal of §17.7's.** `VIEW` and `UCS` both name a thing, save one, restore
 * one, delete and rename through a single command, and this is the same family
 * of gesture. §17.7 split its five because §17.7 NAMES five and says why every
 * editor gesture must be separately typeable and bindable; nothing names
 * anything here, so the shape a drafter already knows wins.
 *
 * ⚠ The names are offered as KEYWORDS beside the verbs, exactly as `VIEW` offers
 * its presets beside Save and Delete: picking one is the common thing, and a
 * command that asked "Save or Restore?" first would put a question in front of
 * the answer.
 */

/** The one component reference in the selection, or a reason there is not one. */
export function chosen(
  ctx: CommandContext,
  /**
   * Accept a component that declares NO parameters. Only `COMPPARAM` does:
   * `Add` is how an authored list that was emptied — or a `COMPNEW` component
   * not yet closed — gets its first one, and refusing it as "an ordinary
   * block" would leave no way back. It must still have a graph; a parameter
   * is a node input, and an ordinary block has none.
   */
  parameterless = false,
): { ref: BlockRefEntity; def: BlockDefinition } | null {
  const refs = [...ctx.drawing.selected]
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is BlockRefEntity => e?.type === "blockref");
  if (refs.length !== 1) {
    ctx.echo(t("component.refuse.selectOne"), "error");
    return null;
  }
  const def = ctx.drawing.block(refs[0].definitionId);
  if (!def) {
    ctx.echo(t("att.refuse.definitionMissing"), "error");
    return null;
  }
  if (!isParametricDefinition(def) || (!parameterless && !Object.keys(def.params ?? {}).length)) {
    ctx.echo(t("component.refuse.notComponent", { name: def.name }), "error");
    return null;
  }
  return { ref: refs[0], def };
}

/**
 * Write a changed definition back, as ONE undoable step.
 *
 * ⚠ Through `RestoreCommand` like every other table write in this application —
 * see the note on `BLOCK`. A direct `setBlock` would be outside the history
 * engine, so Ctrl+Z would leave the configuration behind and the version log
 * would never hear about it.
 */
export function writeDefinition(ctx: CommandContext, before: BlockDefinition, after: BlockDefinition, label: string): void {
  ctx.history.execute(
    new RestoreCommand(
      ctx.drawing,
      { before: [], after: [] },
      { before: [tableRowOf("block", { ...before })], after: [tableRowOf("block", { ...after })] },
      label,
    ),
  );
}

export const componentStateCommand: CommandDef = {
  id: "block.compstate",
  title: "Component State",
  aliases: ["compstate"],
  async run(ctx) {
    const found = chosen(ctx);
    if (!found) return;
    const { ref, def } = found;
    const states = def.configurations ?? [];

    const res = await ctx.getValue({
      // ⚠ The prompt does NOT spell the keywords out, and the first version did:
      // the session appends the list itself, so a prompt naming them shows a
      // drafter the same choice twice. `promptKeywordSweep` caught it.
      prompt: t("compstate.prompt.pick"),
      // ⚠ The saved names FIRST, so a drafter's own words are what completes.
      keywords: [...states.map((s) => s.name), "Save", "Delete", "Rename"],
    });
    if (res.kind !== "keyword") return;

    switch (res.keyword) {
      case "Save":
        return save(ctx, ref, def);
      case "Delete":
        return remove(ctx, def);
      case "Rename":
        return rename(ctx, def);
      default:
        return restore(ctx, ref, def, res.keyword);
    }
  },
};

/** Put this instance on a named configuration. */
function restore(ctx: CommandContext, ref: BlockRefEntity, def: BlockDefinition, name: string): void {
  const state = def.configurations?.find((s) => s.name === name);
  if (!state) {
    ctx.echo(t("compstate.refuse.noSuchState", { name }), "error");
    return;
  }
  /**
   * ⚠⚠ **The instance's own overrides are CLEARED.** Picking a configuration
   * has to mean the drafter gets what the name says; leaving a handle they
   * dragged last week on top would give them a "42 inch" door of some other
   * width, and nothing on screen would explain it. The layering in
   * `effectiveParams` is what makes an override AFTER the pick stick — which is
   * the case that ordering is for.
   */
  const next: BlockRefEntity = { ...ref, state: name, cachedBounds: undefined };
  delete next.params;
  ctx.modify([ref], [next], "Component state");
  ctx.echo(t("compstate.echo.set", { name, component: def.name }));
}

/** Save what this instance is set to now, under a name. */
async function save(ctx: CommandContext, ref: BlockRefEntity, def: BlockDefinition): Promise<void> {
  const res = await ctx.getString({
    prompt: t("compstate.prompt.name"),
    validate: (v) => (v.trim() ? null : t("compstate.validate.needsName")),
  });
  if (res.kind !== "string") return;
  const name = res.value.trim();
  // ⚠ Every value in force, not just the overridden ones: a configuration is a
  // complete answer, so a definition that later moves a default must not move
  // what a saved name stands for.
  //
  // ⚠ Except a DERIVED one: its formula sets it in every configuration, so a
  // value saved for it would never be used — and would come back to life the
  // day the formula is cleared (`withFormula`).
  const inForce = Object.entries(effectiveParams(def, ref)).filter(([k]) => !isDerived(def, k));
  const state: ComponentConfiguration = { name, params: Object.fromEntries(inForce) };
  const rest = (def.configurations ?? []).filter((s) => s.name !== name);
  const after: BlockDefinition = { ...def, configurations: [...rest, state] };
  writeDefinition(ctx, def, after, `Save component state ${name}`);
  ctx.echo(
    tPlural("compstate.echo.saved", Object.keys(state.params).length, {
      name,
      component: def.name,
    }),
  );
}

async function remove(ctx: CommandContext, def: BlockDefinition): Promise<void> {
  const states = def.configurations ?? [];
  if (!states.length) {
    ctx.echo(t("compstate.refuse.none", { name: def.name }), "error");
    return;
  }
  const res = await ctx.getValue({
    prompt: t("compstate.prompt.delete"),
    keywords: states.map((s) => s.name),
  });
  if (res.kind !== "keyword") return;
  const after: BlockDefinition = {
    ...def,
    configurations: states.filter((s) => s.name !== res.keyword),
  };
  /**
   * ⚠ **The instances are NOT touched**, and that is deliberate: a reference
   * naming a configuration that is gone falls back to the declared defaults and
   * KEEPS the name, so putting the configuration back puts every instance back
   * on it. Rewriting them here would make a delete unrecoverable in a way undo
   * hides — the undo puts the row back, not the names it had already erased.
   */
  writeDefinition(ctx, def, after, `Delete component state ${res.keyword}`);
  ctx.echo(t("compstate.echo.deleted", { name: res.keyword }));
}

async function rename(ctx: CommandContext, def: BlockDefinition): Promise<void> {
  const states = def.configurations ?? [];
  if (!states.length) {
    ctx.echo(t("compstate.refuse.none", { name: def.name }), "error");
    return;
  }
  const which = await ctx.getValue({
    prompt: t("compstate.prompt.rename"),
    keywords: states.map((s) => s.name),
  });
  if (which.kind !== "keyword") return;
  const to = await ctx.getString({
    prompt: t("compstate.prompt.newName"),
    validate: (v) => (v.trim() ? null : t("compstate.validate.needsName")),
  });
  if (to.kind !== "string") return;
  const name = to.value.trim();
  const after: BlockDefinition = {
    ...def,
    configurations: states.map((s) => (s.name === which.keyword ? { ...s, name } : s)),
  };
  writeDefinition(ctx, def, after, `Rename component state ${name}`);
  ctx.echo(t("compstate.echo.renamed", { from: which.keyword, to: name }));
}

/**
 * §7.4's ALIGNMENT, turned on or off for a definition — `BALIGN`.
 *
 * ⚠ **A whole command for one boolean, which is this application's own shape
 * rather than an inflation of it**: `ANNOTATIVE` toggles a flag on entities and
 * `HPGAPTOL` is a command for a single tolerance. A property a drafter changes
 * deliberately and rarely is exactly what a command is for, and §11.1 wants it
 * typeable and bindable rather than buried in a panel.
 *
 * ⚠ It takes the definition from a SELECTED reference, like `COMPEDIT` and
 * `COMPSTATE` — a drafter pointing at the door on screen is pointing at the
 * definition, and asking them to name it as well would be asking twice.
 *
 * ⚠⚠ Not gated on being a §17.6 COMPONENT. Other CAD programs tie alignment to
 * their dynamic block; the symbols this helps most are the ones too simple to need a
 * graph, so the refusal `COMPEDIT` makes would be the wrong one here.
 */
export const blockAlignCommand: CommandDef = {
  id: "block.balign",
  title: "Block Align",
  aliases: ["balign"],
  async run(ctx) {
    const refs = [...ctx.drawing.selected]
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is BlockRefEntity => e?.type === "blockref");
    if (refs.length !== 1) {
      ctx.echo(t("balign.refuse.selectOne"), "error");
      return;
    }
    const def = ctx.drawing.block(refs[0].definitionId);
    if (!def) {
      ctx.echo(t("att.refuse.definitionMissing"), "error");
      return;
    }
    const res = await ctx.getValue({
      prompt: t("balign.prompt.on", { name: def.name }),
      keywords: ["Yes", "No"],
    });
    if (res.kind !== "keyword") return;
    const on = res.keyword === "Yes";
    if (on === (def.aligns ?? false)) {
      ctx.echo(t(on ? "balign.echo.alreadyOn" : "balign.echo.alreadyOff", { name: def.name }));
      return;
    }
    const after: BlockDefinition = { ...def };
    if (on) after.aligns = true;
    else delete after.aligns;
    // ⚠ CANONICAL ENGLISH, like every other undo label: it is appended to the
    // version log and read by whoever opens the file next.
    if (on) writeDefinition(ctx, def, after, `Align ${def.name}`);
    else writeDefinition(ctx, def, after, `Stop aligning ${def.name}`);
    // ⚠ Says it takes effect on the NEXT insertion, because it does: existing
    // references keep the rotation they were placed with. A drafter told only
    // "alignment is on" would reasonably expect what is already on screen to
    // turn, and be looking for a defect that is not there.
    ctx.echo(t(on ? "balign.echo.on" : "balign.echo.off", { name: def.name }));
  },
};

/**
 * §17.6 — a NEW, empty component to build a graph in (added 2026-09-02).
 *
 * ⚠⚠ **This is the door that made the block editor the place you BUILD**, rather
 * than only the place you go back to. Until it existed the sole route to a
 * component was to build a graph loose in the drawing and `NODEPROMOTE` it out —
 * which works, and puts scaffolding in a drawing that is not the thing you are
 * making. The reading asked for is the better one: make it somewhere, then
 * deploy it with `INSERT`.
 *
 * ⚠⚠ `NODEPROMOTE` is NOT replaced, and the reason given: a drafter may need to
 * see what the thing does in their actual drawing. An edit tab shows a
 * component against nothing — no walls to sit against, nothing already drawn to
 * judge it by — so building loose and promoting afterwards is the only route
 * that lets a drafter see it IN CONTEXT while they get it right. Two routes,
 * two needs; neither is the legacy of the other.
 *
 * ⚠ The definition is created EMPTY and draws nothing until a graph is built in
 * it. That is honest rather than awkward: `PURGE` removes it if the drafter
 * closes the tab having made nothing, so an abandoned attempt cleans itself up.
 */
export const componentNewCommand: CommandDef = {
  id: "block.compnew",
  title: "Component New",
  aliases: ["compnew"],
  async run(ctx) {
    const res = await ctx.getString({
      prompt: t("compnew.prompt.name"),
      validate: (v) => {
        const name = v.trim();
        if (!name) return t("block.validate.needsName");
        return ctx.drawing.blockByName(name) ? t("block.validate.nameTaken", { name }) : null;
      },
    });
    if (res.kind !== "string") return;
    const name = res.value.trim();
    const def: BlockDefinition = {
      // ⚠ The NAME as the id, which is what `BLOCK` does and what `PURGE`,
      // `INSERT` and the Blocks panel all look a definition up by.
      id: name,
      name,
      basePoint: pt(0, 0),
      entities: [],
      // ⚠ An EMPTY graph rather than none. `componentContents` decides whether a
      // definition is a component by whether this field exists, so a definition
      // created without it would be an ordinary block that the node editor
      // refuses to open — which is the one thing this command exists to avoid.
      graph: emptyGraph(),
      params: {},
    };
    writeDefinition(ctx, def, def, `New component ${name}`);
    // ⚠ EMITTED, so a component made by typing `COMPNEW` opens the same way one
    // made from the rail does. The command cannot open a tab itself — the
    // context withholds the session — and the shell can.
    bus.emit("block:edit", { documentId: ctx.drawing.id, name });
    ctx.echo(t("compnew.echo.made", { name }));
  },
};
