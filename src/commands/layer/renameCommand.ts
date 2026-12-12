import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { t, tPlural } from "../../i18n/t";
import {
  blockRenameRefusal,
  namesOf,
  RenameBlockCommand,
  RenameLayerCommand,
  RenameStyleCommand,
  renameRefusal,
  RESERVED,
  type RenameKind,
} from "../../engine/commands/renameCommands";
import {
  layoutRenameRefusal,
  RenameLayoutCommand,
} from "../../engine/commands/layoutCommands";
import type { CommandContext } from "../types";

/**
 * The BLOCK half (spec.md §7.4).
 *
 * ⚠⚠ **A block is NOT added to `RenameKind`, and that is deliberate.** That
 * union's contract — stated above it and again at `blockRenameRefusal` — is that
 * all three of its members keep their NAME AS THEIR ID, which is what lets
 * `renameRefusal` match a row by comparing against `from` and what makes
 * renaming one a migration of every reference. A `BlockDefinition` carries `id`
 * and `name` separately and a reference points at `definitionId`, so a rename
 * here touches one field and can leave nothing dangling. Folding it into the
 * union to share four lines would bend an invariant three kinds depend on.
 *
 * **What RENAME gains is a KIND ANSWER, not a `RenameKind`.** The prompt is a
 * surface; the union is an engine contract; they were never the same list.
 * `renameStyle` is the precedent — its own function rather than a branch
 * threaded through the layer path, "because interleaving two prompt sequences
 * is how one of them ends up asking the wrong question".
 *
 * ⚠ `blockRenameRefusal` and `RenameBlockCommand` were already written, keyed,
 * and covered by `renameBlock.test.ts` — with nothing registered that could
 * reach them. Only the wiring is new.
 */
async function renameBlock(ctx: CommandContext): Promise<void> {
  const blocks = ctx.drawing.blocks();
  if (!blocks.length) {
    ctx.echo(t("avail.noBlocks", { block: "BLOCK" }), "error");
    return;
  }
  const which = await ctx.getString({
    // ⚠ Block NAMES are drawing data and are substituted, exactly as the layer
    // and style lists are.
    prompt: t("rename.prompt.whichBlock", { names: blocks.map((b) => b.name).join("/") }),
    validate: (v) =>
      blocks.some((b) => b.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("rename.refuse.noSuchBlock"),
  });
  if (which.kind !== "string") return;
  const from = blocks.find((b) => b.name.toLowerCase() === which.value.trim().toLowerCase());
  if (!from) return;

  const to = await ctx.getString({
    prompt: t("rename.prompt.newName", { from: from.name }),
    // ⚠ The XREF refusal lives in here, not above: an xref's name comes from the
    // file and the next RELOAD would put it back (§7.5). Refusing at the CHOICE
    // would be wrong — the drafter may be picking it to read the reason.
    validate: (v) => blockRenameRefusal(ctx.drawing, from.id, v),
  });
  if (to.kind !== "string") return;
  const name = to.value.trim();
  if (name === from.name) return;

  ctx.history.execute(new RenameBlockCommand(ctx.drawing, from.id, name));
  ctx.echo(t("rename.echo.blockRenamed", { from: from.name, to: name }));
}

/**
 * The SHEET half (spec.md §9).
 *
 * ⚠ Sheets are not a `RenameKind` for the same structural reason blocks are not:
 * a `Layout` has an `id` and a `name`, and `activeSpace` points at the id.
 *
 * ⚠ `layoutRenameRefusal` already existed too — written for `SpaceTabs`'s
 * in-place rename, which was the ONLY way to rename a sheet before this. That is
 * what made it invisible to a keyboard binding, a macro and a bridge alike.
 */
async function renameSheet(ctx: CommandContext): Promise<void> {
  const sheets = ctx.drawing.layouts();
  if (!sheets.length) {
    // ⚠ NOT `avail.noSheets` — that one opens "Nothing to plot", which is true
    // where PLOT uses it and a non-sequitur to a drafter who is renaming.
    ctx.echo(t("rename.refuse.noSheets", { layout: "LAYOUT" }), "error");
    return;
  }
  const which = await ctx.getString({
    prompt: t("rename.prompt.whichSheet", { names: sheets.map((l) => l.name).join("/") }),
    validate: (v) =>
      sheets.some((l) => l.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("rename.refuse.noSuchSheet"),
  });
  if (which.kind !== "string") return;
  const from = sheets.find((l) => l.name.toLowerCase() === which.value.trim().toLowerCase());
  if (!from) return;

  const to = await ctx.getString({
    prompt: t("rename.prompt.newName", { from: from.name }),
    validate: (v) => layoutRenameRefusal(ctx.drawing, from.id, v),
  });
  if (to.kind !== "string") return;
  const name = to.value.trim();
  if (name === from.name) return;

  ctx.history.execute(new RenameLayoutCommand(ctx.drawing, from.id, name));
  ctx.echo(t("rename.echo.sheetRenamed", { from: from.name, to: name }));
}

/**
 * The style half, which is the same migration over a narrower set of references.
 *
 * Its own function rather than a branch threaded through the layer path: they
 * share the refusal rules and nothing else, and interleaving two prompt
 * sequences is how one of them ends up asking the wrong question.
 */
async function renameStyle(ctx: CommandContext, kind: "textstyle" | "dimstyle"): Promise<void> {
  const names = namesOf(ctx.drawing, kind);
  const which = await ctx.getString({
    // ⚠ The bracket list is STYLE NAMES — drawing data — and is substituted.
    prompt: t("rename.prompt.whichStyle", { names: names.join("/") }),
    validate: (v) =>
      names.some((n) => n.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("rename.refuse.noSuchStyle"),
  });
  if (which.kind !== "string") return;
  const from = names.find((n) => n.toLowerCase() === which.value.trim().toLowerCase());
  if (!from) return;

  if (from === RESERVED[kind]) {
    ctx.echo(t("rename.refuse.reservedStyle", { name: from }), "error");
    return;
  }

  const to = await ctx.getString({
    prompt: t("rename.prompt.newName", { from }),
    validate: (v) => renameRefusal(ctx.drawing, kind, from, v),
  });
  if (to.kind !== "string") return;
  const name = to.value.trim();
  if (name === from) return;

  ctx.history.execute(new RenameStyleCommand(ctx.drawing, kind, from, name));
  // ⚠ "Everything using it" includes the CURRENT-style settings, which are not
  // entities and so are not reached by the migration. This mattered the moment
  // DIMSTYLE could make a style other than Standard current: renaming that style
  // left `drafting.dimStyle` naming one that no longer exists, and every new
  // dimension silently fell back to Standard.
  const drafting = useSettingsStore.getState().drafting;
  const field = kind === "dimstyle" ? "dimStyle" : "textStyle";
  if (drafting[field] === from) {
    useSettingsStore.getState().setDrafting({ [field]: name });
  }
  ctx.echo(t("rename.echo.styleRenamed", { from, to: name }));
}

/**
 * RENAME (spec.md §14 gap 12).
 *
 * The name IS the id, so this is a migration rather than a field edit — see
 * `renameCommands.ts` for what that means and what it refuses.
 *
 * **Layer 0 cannot be renamed.** It is the layer block geometry is drawn on to
 * inherit the insertion's layer (§7.4), so its name is part of the file format's
 * meaning rather than a label a drafter chose. Other CAD programs forbid it for the
 * same reason, and a drafter who tried would find out at the worst possible moment.
 */
/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening with
 * that suffix counts as keyed, because the helper resolves the catalogue itself.
 * `ctx.echo(cond ? t(a) : t(b))` does NOT — that detector reads the call's first
 * token and cannot see into a ternary, which is deliberate over-inclusiveness.
 */
const renamedMessage = (from: string, to: string, used: number): string =>
  used
    ? tPlural("rename.echo.layerRenamedWith", used, { from, to })
    : t("rename.echo.layerOnly", { from, to });

export const renameCommand: CommandDef = {
  id: "layer.rename",
  title: "Rename",
  aliases: ["rename", "ren"],

  async run(ctx) {
    const kindAnswer = await ctx.getString({
      /**
       * ⚠⚠ **A REAL `keywords:` ARRAY, and it was a bracket list written into
       * the sentence until 2026-09-05.**
       *
       * `prompt.line.keywords` is what renders `[…]` on the command line for
       * every other prompt in the product — `line.ts` asks `t("prompt.nextPoint")`
       * and lets the session draw the brackets. This one wrote its own, and the
       * cost was not cosmetic:
       *
       * - **`promptKeywords.ts` reads literal `keywords:` arrays**, so `Layer`,
       *   `Textstyle` and `Dimstyle` were ABSENT from `surface.json` — and
       *   `release.mjs`, which refuses a patch release that moves the surface,
       *   would have allowed `Textstyle` → `TextStyle` and broken every macro
       *   that types it. Exactly the defect the keyword census was added to stop.
       * - **A driver read `pendingPrompt.keywords` and got `[]`**, leaving it to
       *   parse an English sentence — which in a French session is not English.
       *   `plan.md` Phase 6 needs this prompt to describe itself.
       *
       * ⚠ **The array must stay a LITERAL here.** `keywords: RENAME_KINDS` is
       * invisible to the census for the same reason the bracket list was, and
       * `promptKeywords.ts` says so in its own header. The duplication with the
       * `validate` list below is guarded by a test rather than removed.
       *
       * ⚠ The drafter's experience is unchanged: `matchKeyword` takes an
       * unambiguous PREFIX, so `l`, `t`, `d` and the full words all still work
       * exactly as the regex allowed — and `b` and `s` now do too. What changed
       * is that the answer arrives as `kind: "keyword"`.
       */
      prompt: t("rename.prompt.what"),
      keywords: ["Layer", "Textstyle", "Dimstyle", "Block", "Sheet"],
      defaultValue: "Layer",
      // ⚠ Reached only by an answer NO keyword matched — `matchKeyword` resolves
      // first. Kept rather than reduced to an unconditional refusal, because it
      // is the statement of what this prompt accepts and it is what answers an
      // unmatched one.
      validate: (v) =>
        /^(l|layer|t|text|textstyle|d|dim|dimstyle|b|block|s|sheet)?$/i.test(v.trim())
          ? null
          : t("rename.validate.what", {
              options: "Layer, Textstyle, Dimstyle, Block, Sheet",
            }),
    });
    if (kindAnswer.kind === "cancelled") return;
    // ⚠ BOTH shapes. A keyword answer is the common path now; an empty Enter
    // still returns the `defaultValue` as a STRING, and so does anything the
    // regex above lets through. Reading only `.value` would have made Enter —
    // the commonest answer of all — fall out of the command silently.
    const answer = (
      kindAnswer.kind === "keyword" ? kindAnswer.keyword : kindAnswer.value
    )
      .trim()
      .toLowerCase();
    /**
     * ⚠⚠ **Block and Sheet are answered BEFORE the `RenameKind` is chosen, and
     * they never become one.** The union is an engine contract about names that
     * are ids; this is a prompt. Deriving a `RenameKind` first and then special
     * casing two of its values would have made the union carry members
     * `renameRefusal` cannot handle.
     *
     * ⚠ The initials do not collide: l, t, d, b, s are five distinct letters,
     * and the `validate` above is what stops a sixth answer reaching the
     * `"layer"` fallback silently.
     */
    if (answer.startsWith("b")) return renameBlock(ctx);
    if (answer.startsWith("s")) return renameSheet(ctx);

    const kind: RenameKind = answer.startsWith("t")
      ? "textstyle"
      : answer.startsWith("d")
        ? "dimstyle"
        : "layer";

    if (kind !== "layer") return renameStyle(ctx, kind);

    const layers = ctx.drawing.layers();
    const which = await ctx.getString({
      prompt: t("rename.prompt.whichLayer", { names: layers.map((l) => l.name).join("/") }),
      defaultValue: ctx.drawing.activeLayer,
      validate: (v) =>
        layers.some((l) => l.name.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("rename.refuse.noSuchLayer"),
    });
    if (which.kind !== "string") return;
    const from = layers.find(
      (l) => l.name.toLowerCase() === which.value.trim().toLowerCase(),
    );
    if (!from) return;

    if (from.id === RESERVED.layer) {
      // ⚠ `0` is the layer's stored NAME and is substituted, not written in.
      ctx.echo(t("rename.refuse.reservedLayer", { name: "0" }), "error");
      return;
    }

    const to = await ctx.getString({
      prompt: t("rename.prompt.newName", { from: from.name }),
      validate: (v) => renameRefusal(ctx.drawing, "layer", from.id, v),
    });
    if (to.kind !== "string") return;
    const name = to.value.trim();
    if (name === from.name) return;

    const used = ctx.drawing.layerUsage().get(from.id) ?? 0;
    ctx.history.execute(new RenameLayerCommand(ctx.drawing, from.id, name));
    // ⚠ TWO keys and a `tPlural` — this file was on `PLURALISES_ITSELF` for
    // exactly this line, and French is SINGULAR at zero.
    ctx.echo(renamedMessage(from.name, name, used));
  },
};
