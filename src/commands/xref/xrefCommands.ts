import { t, tPlural } from "../../i18n/t";
import { DetachXrefCommand } from "../../engine/commands/blockCommands";
import type { History } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import type { Drawing } from "../../engine/scene/drawing";
import {
  isNested,
  isXref,
  mergeXrefLayers,
  mergeXrefStyles,
  xrefPrefix,
  type XrefMode,
} from "../../engine/scene/xref";
import { loadXref, type LoadExternalDrawing, type ReadDrawing, type XrefLoad } from "../../io/xrefLoad";
import { loadExternalXrefDrawing } from "./xrefImport";
import { amdrRead, pickDrawing } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import { onOffPrompt } from "../format";
import type { CommandContext, CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";
import { ghostEntities } from "../ghost";

/**
 * XREF — external references (spec.md §7.5).
 *
 * **Attach, Overlay and Reload, and nothing else, because §7.5 specifies nothing
 * else.** The conventional XREF palette also offers Unload and Detach, and both were
 * written and then deleted here: §7.5 names neither, and it turns out neither is
 * needed. An xref IS a block definition (§7.4), so ERASE takes the reference and
 * PURGE takes the definition it leaves unused — the same two commands, with the
 * same refusals, that a drafter already uses on a block. Adding a third and
 * fourth spelling of them would have been inventing a feature and calling it a
 * spec, which is the one thing the working practice here forbids.
 *
 * *(Recorded inline in §7.5 as well, with the argument, so it reads as a
 * decision rather than as an omission.)*
 */

/** How this build reads a referenced drawing. Injected in tests. */
const readDrawing: ReadDrawing = (path) => amdrRead(path);

/** Every external reference the host holds, top-level ones first. */
export function xrefs(drawing: Drawing): BlockDefinition[] {
  return drawing
    .blocks()
    .filter(isXref)
    .sort((a, b) => Number(isNested(a.source!)) - Number(isNested(b.source!)));
}

/** The ones a drafter attached HERE — the only ones Reload applies to. */
export const directXrefs = (drawing: Drawing): BlockDefinition[] =>
  xrefs(drawing).filter((d) => !isNested(d.source!));

/**
 * Merge everything a load brought into the host (spec.md §7.5).
 *
 * ONE function, called by Attach, by Reload and by the reload OPEN runs — the
 * same arrangement `purgeBlock` and `restoreNamedView` make, and for the same
 * reason: three copies of "and now merge the layers" is how one of them ends up
 * not knowing about VISRETAIN.
 *
 * The MERGE order matters and is not arbitrary. Definitions go in last, after
 * the layers and styles their geometry resolves through, so nothing is ever
 * momentarily drawn against a layer table that does not have its layer yet.
 */
export function applyXref(drawing: Drawing, load: XrefLoad, visretain: boolean): void {
  drawing.setLayers(mergeXrefLayers(drawing.layers(), load.layers, visretain));
  drawing.setDimStyles(mergeXrefStyles(drawing.dimStyles(), load.dimStyles, visretain));
  drawing.setTextStyles(mergeXrefStyles(drawing.textStyles(), load.textStyles, visretain));
  for (const b of load.blocks) drawing.setBlock(b);
  drawing.setBlock(load.definition);
}

/** What the drafter is told after a load — one place, so every caller agrees. */
export function describeLoad(load: XrefLoad): string {
  const src = load.definition.source!;
  if (src.status === "unresolved") {
    return t("xref.describe.unresolved", {
      name: load.definition.name,
      problem: src.problem ?? "",
    });
  }
  const nested = load.blocks.filter((b) => b.source).length;
  // ⚠ Each count is its own tPlural pair, and the COMMAS live in the sentence
  // rather than here — a language that punctuates a list differently can reach
  // them. Two whole sentences rather than one with an appended clause, because
  // an optional part needs two keys (rule 3 in `t.ts`).
  const parts = {
    name: load.definition.name,
    objects: tPlural("xref.count.objects", load.definition.entities.length),
    nested: tPlural("xref.count.nested", nested),
    layers: tPlural("xref.count.layers", load.layers.length),
  };
  return t(nested ? "xref.describe.loadedNested" : "xref.describe.loaded", parts);
}

/**
 * Re-read a reference from its file and merge it back in (spec.md §7.5).
 *
 * Exported because three surfaces need it — the command, the panel's Reload
 * button, and OPEN — and because it is where §7.5's VISRETAIN sentence is
 * actually honoured: "on reload, new geometry is merged in but the host's
 * overrides survive".
 *
 * Returns the sentence to report, and never throws: a reload of a file that has
 * moved must leave the drawing exactly as it was, showing the geometry it was
 * saved with, and say so.
 */
/**
 * ⚠⚠ **A FLAG, not a sentence.** Three call sites decided severity with
 * `said.startsWith("Reloaded")` — the command, the Xrefs panel and OPEN's
 * post-load pass. **Translate that message and every SUCCESSFUL reload reports
 * as an error**, silently, in all three.
 *
 * That is the identity/display confusion at its worst: the message was being
 * used as CONTROL FLOW. A translation is supposed to change what a drafter
 * reads, never what the code does.
 */
export interface XrefReloadResult {
  readonly ok: boolean;
  readonly message: string;
}

export async function reloadXref(
  drawing: Drawing,
  def: BlockDefinition,
  read: ReadDrawing = readDrawing,
  visretain = useSettingsStore.getState().drafting.visretain,
  loadExternal: LoadExternalDrawing = loadExternalXrefDrawing,
): Promise<XrefReloadResult> {
  const src = def.source;
  if (!src) return { ok: false, message: t("xref.echo.notAReference", { name: def.name }) };
  if (isNested(src)) {
    return {
      ok: false,
      message: t("xref.echo.nested", {
        name: def.name,
        via: xrefPrefix(src.via[src.via.length - 1]),
      }),
    };
  }
  const load = await loadXref({
    path: src.path,
    mode: src.mode,
    hostPath: drawing.filePath,
    read,
    loadExternal,
  });
  if (load.definition.source!.status === "unresolved") {
    // The DEFINITION is not replaced — only its status. Swapping in the empty
    // one the loader returns would delete geometry because a file was briefly
    // unreachable, and a drafter would have no way to get it back.
    drawing.setBlock({
      ...def,
      source: { ...src, status: "unresolved", problem: load.definition.source!.problem },
    });
    return {
      ok: false,
      message: t("xref.echo.unresolved", {
        name: def.name,
        // ⚠ `?? ""` because `problem` is optional: the template literal this
        // replaced would have rendered the word "undefined" to a drafter.
        problem: load.definition.source!.problem ?? "",
      }),
    };
  }
  applyXref(drawing, load, visretain);
  return { ok: true, message: t("xref.echo.reloaded", { what: describeLoad(load) }) };
}

/**
 * Reload every direct reference — what OPEN does once the drawing is on screen.
 *
 * **AFTER the open, not during it**, which is §7.5's "loading a large reference
 * must not freeze the UI" taken at its word. The host carries a cached copy of
 * every reference (see `amdr.ts`), so the drawing is complete and drawable the
 * moment it is parsed; this pass replaces that copy with what is on disk now.
 * The alternative — resolving references before the first paint — would make
 * every open as slow as the slowest file somebody else is editing.
 */
export async function reloadAll(
  drawing: Drawing,
  read: ReadDrawing = readDrawing,
  loadExternal: LoadExternalDrawing = loadExternalXrefDrawing,
): Promise<XrefReloadResult[]> {
  const out: XrefReloadResult[] = [];
  for (const def of directXrefs(drawing)) {
    out.push(await reloadXref(drawing, def, read, useSettingsStore.getState().drafting.visretain, loadExternal));
  }
  return out;
}

/** Attach or overlay a file, and place the reference (spec.md §7.5). */
async function attach(
  ctx: CommandContext,
  mode: XrefMode,
  browse = false,
  presetPath?: string,
): Promise<void> {
  let path: string | null;
  if (presetPath) {
    path = presetPath;
  } else if (browse) {
    /**
     * ⚠ Straight to the picker — the Xrefs panel's "+ Attach" asked for the
     * graphical route by being a button. The typed path below is NOT retired by
     * this: XREF from the command line still offers it, which is the half that
     * a moved consultant drawing and anything driving Draft depend on.
     */
    path = await pickDrawing();
    if (!path) {
      ctx.echo(t("xref.echo.nothingChosen"));
      return;
    }
  } else {
    const pathRes = await ctx.getString({
      // TYPED as well as browsed, deliberately. Every other file command here
      // goes straight to the native picker, and an xref is the one that must
      // not: the path is the thing a drafter re-types when a consultant's
      // drawing moves, and the thing anything driving Draft has to be able to
      // say.
      prompt: t("xref.prompt.pathOrBrowse"),
      keywords: ["Browse"],
      validate: (v) => (v.trim() ? null : t("xref.validate.pathOrBrowse")),
    });
    if (pathRes.kind === "keyword") {
      path = await pickDrawing();
      if (!path) {
        ctx.echo(t("xref.echo.nothingChosen"));
        return;
      }
    } else if (pathRes.kind === "string") {
      path = pathRes.value.trim();
    } else return;
  }

  const prefix = xrefPrefix(path);
  const existing = ctx.drawing.block(prefix);
  if (existing && !existing.source) {
    // §7.5's mangling makes every INCOMING name unique; the reference's own name
    // is the one identifier it cannot prefix, so this is the one collision left.
    ctx.echo(t("xref.refuse.nameTaken", { name: prefix }), "error");
    return;
  }

  const load = await loadXref({
    path,
    mode,
    hostPath: ctx.drawing.filePath,
    read: readDrawing,
    loadExternal: loadExternalXrefDrawing,
  });
  const src = load.definition.source!;
  if (src.status === "unresolved") {
    ctx.echo(t("xref.refuse.couldNotReference", { path, problem: src.problem ?? "" }), "error");
    return;
  }
  if (!load.definition.entities.length) {
    ctx.echo(t("xref.refuse.noGeometry", { path }), "error");
    return;
  }

  const visretain = useSettingsStore.getState().drafting.visretain;
  applyXref(ctx.drawing, load, visretain);
  for (const note of load.notes) ctx.echo(note);
  ctx.echo(t("xref.echo.referenced", { what: describeLoad(load) }));

  const at = await ctx.getPoint({
    prompt: t("xref.prompt.insertionPoint"),
    keywords: ["Origin"],
    onPreview: (p, ghost) => {
      const preview: BlockRefEntity = {
        id: "preview",
        layerId: ctx.drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields(load.definition.id, p),
      };
      // ⚠ The preview seam rather than `flatten` — an xref is exactly the case
      // that holds annotation, and its ghost showed only the lines.
      const parts = flattenBlockRef(preview, (id) => ctx.drawing.block(id));
      ghostEntities(ghost, parts, ctx.drawing, 0.05);
    },
  });
  if (at.kind === "cancelled") {
    // The DEFINITION stays, and that is not a leak: it is the state UNLOAD
    // describes in other CAD programs, and the way back is to run XREF again and
    // place it — no second read of the file, which is the expensive half.
    ctx.echo(t("xref.echo.loadedNotPlaced", { name: load.definition.name }));
    return;
  }
  // §7.5's own words: the reference is placed at the ORIGIN by default, so the
  // two drawings line up exactly as they were drawn.
  const point = at.kind === "keyword" ? { x: 0, y: 0 } : at.point;

  const ref: BlockRefEntity = {
    id: ctx.nextId(),
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(load.definition.id, point),
  };
  ctx.commit([ref], mode === "attach" ? "Attach xref" : "Overlay xref");
  ctx.echo(
    t(mode === "attach" ? "xref.echo.attachedAt" : "xref.echo.overlaidAt", {
      name: load.definition.name,
      x: point.x,
      y: point.y,
    }),
  );
}

/**
 * One row of the XREF listing.
 *
 * ⚠ A `…Message(` helper for the reason `planeGuard` grew two: the row is a
 * four-way choice between keys, and a choice written inline in `ctx.echo(...)`
 * reads as English to `echoInventory` however completely it is keyed.
 */
function listRowMessage(d: BlockDefinition, used: number): string {
  const s = d.source!;
  const parts = {
    name: d.name,
    mode: t(s.mode === "attach" ? "xref.mode.attach" : "xref.mode.overlay"),
    status: t(s.status === "loaded" ? "xref.status.loaded" : "xref.status.unresolved"),
    count: tPlural("xref.count.references", used),
    path: s.path,
    via: isNested(s) ? xrefPrefix(s.via[s.via.length - 1]) : "",
    problem: s.problem ?? "",
  };
  if (isNested(s)) {
    return t(s.problem ? "xref.list.rowThroughProblem" : "xref.list.rowThrough", parts);
  }
  return t(s.problem ? "xref.list.rowProblem" : "xref.list.row", parts);
}

/** The listing — every reference, its file, its kind and where it stands. */
function list(ctx: CommandContext): void {
  const all = xrefs(ctx.drawing);
  if (!all.length) {
    ctx.echo(t("xref.echo.noReferences"));
    return;
  }
  const usage = ctx.drawing.blockUsage();
  for (const d of all) ctx.echo(listRowMessage(d, usage.get(d.id) ?? 0));
}

/**
 * Take a reference back out of the drawing (spec.md §7.5).
 *
 * Exported like `reloadXref` and for the same reason: the command and the Xrefs
 * panel both need it, and two copies of "and now erase the references first" is
 * how one of them ends up not knowing about nesting.
 *
 * Returns the reason it cannot happen, or null having done it.
 */
export function detachXref(
  drawing: Drawing,
  def: BlockDefinition,
  history: History,
): string | null {
  const src = def.source;
  if (!src) return t("xref.refuse.notAReference", { name: def.name });
  /**
   * ⚠ A NESTED reference cannot be detached alone, which is the rule RELOAD
   * already keeps: its geometry belongs to the parent's resolution, so removing
   * it here would be undone by the parent's next reload — and the drafter would
   * be told nothing.
   */
  if (isNested(src)) {
    return t("xref.refuse.detachNested", { name: def.name, via: xrefPrefix(src.via[src.via.length - 1]) });
  }
  const cmd = new DetachXrefCommand(drawing, def.id);
  if (cmd.empty) return t("block.refuse.noSuchDefinition");
  // ⚠ Refused BEFORE anything is written — see `DetachXrefCommand.heldBy`.
  if (cmd.heldBy.length) {
    return t("xref.refuse.detachPlacedInBlock", {
      name: def.name,
      blocks: cmd.heldBy.map((b) => b.name).join(", "),
    });
  }
  history.execute(cmd);
  return null;
}

/**
 * XREF ▸ Detach: name a reference, then take it out.
 *
 * ⚠ Modelled on the Reload branch, including the rule that NAMES ARE DATA and
 * only `[All]`-style choices are keywords — a reference called "Attach" must not
 * be swallowed by a keyword of the same spelling.
 */
async function detach(ctx: CommandContext): Promise<void> {
  const direct = directXrefs(ctx.drawing);
  if (!direct.length) {
    ctx.echo(t("xref.refuse.nothingToDetach"), "error");
    return;
  }
  ctx.echo(t("xref.echo.referencesAre", { names: direct.map((d) => d.name).join(", ") }));
  const which = await ctx.getString({
    prompt: t("xref.prompt.detachWhich"),
    validate: (v) =>
      direct.some((d) => d.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("xref.validate.noSuchReference"),
  });
  if (which.kind === "cancelled") return;
  if (which.kind !== "string") return;
  const target = direct.find((d) => d.name.toLowerCase() === which.value.trim().toLowerCase())!;
  const why = detachXref(ctx.drawing, target, historyFor(ctx.drawing));
  ctx.echo(why ?? t("xref.echo.detached", { name: target.name }), why ? "error" : "info");
}

/**
 * The action XREF should take without asking, set by the Xrefs panel.
 *
 * **§3.4's noun-verb rule applied to a VERB**, and the same shape
 * `preselectBlock` takes one level over: a drafter who clicked "Attach" has
 * already answered "what would you like to do", and asking again — with the
 * default sitting on *List* — is the panel forgetting what its own button said.
 *
 * ⚠ **Consumed on read**, like the block preselection and §6.8's snap override.
 * One that outlived the command it was made for would fire on some later XREF
 * and nothing on screen would explain why a file chooser had opened.
 */
type XrefAction = "Attach" | "Overlay" | "Detach";

/**
 * ⚠⚠ **`browse` rides along with the action, because a BUTTON is a different
 * gesture from a typed command.** `attach` offers a typed path on purpose — the
 * comment there is worth keeping: a path is what a drafter re-types when a
 * consultant's drawing moves, and it is what anything driving Draft has to be
 * able to say. That argument is about the COMMAND. A drafter who clicked
 * "+ Attach" in a panel has already chosen the graphical route and should get
 * the file browser, not a prompt whose second keyword is the thing they meant.
 */
let preselectedAction: { action: XrefAction; browse: boolean; path?: string } | null = null;

export function preselectXrefAction(
  action: XrefAction,
  opts: { browse?: boolean; path?: string } = {},
): void {
  preselectedAction = {
    action,
    browse: opts.browse ?? false,
    ...(opts.path !== undefined ? { path: opts.path } : {}),
  };
}

export function clearPreselectedXrefAction(): void {
  preselectedAction = null;
}

function takeXrefAction(): { action: XrefAction; browse: boolean; path?: string } | null {
  const a = preselectedAction;
  preselectedAction = null;
  return a;
}

export const xrefCommand: CommandDef = {
  id: "xref.manage",
  title: "Xref",
  aliases: ["xref", "xr", "xattach", "xa"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.xref");
    // ⚠ Taken BEFORE the prompt is built, and unconditionally, so the value is
    // consumed even on a path that then returns early — a preselection left
    // behind is one that fires on somebody's next XREF.
    const preset = takeXrefAction();
    const what = preset
      ? ({ kind: "keyword", keyword: preset.action } as const)
      : await ctx.getString({
          // ⚠ Rewritten after reading it in the app. The first version —
          // "Attach a drawing, or reload and list what is referenced <List>,
          // or" — put the default in the middle of a sentence trying to
          // describe every keyword at once, and read as a muddle.
          prompt: t("xref.prompt.what"),
          keywords: ["Attach", "Overlay", "Reload", "Detach", "List"],
          defaultValue: "List",
        });
    if (what.kind === "cancelled") return;
    const choice = what.kind === "keyword" ? what.keyword : "List";

    if (choice === "Attach" || choice === "Overlay") {
      await attach(ctx, choice === "Attach" ? "attach" : "overlay", preset?.browse ?? false, preset?.path);
      return;
    }
    if (choice === "List") {
      list(ctx);
      return;
    }
    if (choice === "Detach") {
      await detach(ctx);
      return;
    }

    const direct = directXrefs(ctx.drawing);
    if (!direct.length) {
      ctx.echo(t("xref.refuse.nothingToReload"), "error");
      return;
    }
    // Names are data; `[All]` is the keyword. See PURGE for the same call.
    ctx.echo(t("xref.echo.referencesAre", { names: direct.map((d) => d.name).join(", ") }));
    const which = await ctx.getString({
      prompt: t("xref.prompt.reloadWhich"),
      keywords: ["All"],
      validate: (v) =>
        direct.some((d) => d.name.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("xref.validate.noSuchReference"),
    });
    if (which.kind === "cancelled") return;
    const targets =
      which.kind === "keyword"
        ? direct
        : [direct.find((d) => d.name.toLowerCase() === which.value.trim().toLowerCase())!];
    for (const d of targets) {
      const said = await reloadXref(ctx.drawing, d);
      ctx.echo(said.message, said.ok ? "info" : "error");
    }
  },
};

/**
 * VISRETAIN (spec.md §7.5) — do the host's layer overrides survive a reload?
 *
 * §11.1's rule rather than an extra: the merge reads this field, so something
 * has to be able to write it. A field the engine consults on every reload and
 * nothing can change is the exact shape of the nine defects the settings sweep
 * has now found, and adding a tenth in the same commit as the code that reads it
 * would have been careless.
 */
export const visretainCommand: CommandDef = {
  id: "settings.visretain",
  title: "Xref Layer Overrides",
  aliases: ["visretain"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.visretain;
    const res = await ctx.getValue({
      prompt: onOffPrompt(
        t("visretain.subject"),
        current,
        t("visretain.on"),
        // ⚠ "take the referenced file's" — a possessive with nothing to own.
        // It read as an option label while a number sat in front of it; behind
        // "OFf to" it is plainly an unfinished sentence. Same defect as
        // PROJMODE's "coplanar only", found the same way.
        t("visretain.off"),
      ),
      keywords: ["ON", "OFf"],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ visretain: next });
    ctx.echo(t(next ? "visretain.echo.on" : "visretain.echo.off"));
  },
};
