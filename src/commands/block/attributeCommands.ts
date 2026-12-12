import { t, tPlural } from "../../i18n/t";
import {
  makeText,
  type BlockRefEntity,
  type Entity,
  type TextEntity,
} from "../../engine/scene/entity";
import { extractAttributes } from "../../engine/export/attributeExtract";
import { fitColumns, makeTable, withCells } from "../draw/tableCommands";
import { textAdvance } from "../../engine/scene/textExtent";
import { pickSaveAs, writeTextFile } from "../../ipc/commands";
import { blocked, needsAttributedReference } from "../availability";
import { attributeDefsOf, type AttributeDef } from "../../engine/scene/block";
import { useSettingsStore } from "../../state/settingsStore";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";
import { errorText } from "../errorText";
import { exportBaseName } from "../../state/documents";

/**
 * ATTDEF and ATTEDIT — §7.4's ATTRIBUTES.
 *
 * "Text fields whose value is per-instance — the geometry is shared but a
 * room-tag block's number differs at every insertion." §7.4 named three things it
 * needed, and this file is two of them: the surface that AUTHORS a placeholder,
 * and the surface that EDITS an instance's values. The third — a text entity that
 * knows it is a placeholder — is `TextEntity.tag`, one optional field, because an
 * attribute definition IS a text with a name.
 *
 * The third route in is INSERT, which asks for a value per tag as it places the
 * reference. That is where a drafter meets attributes most, and it lives in
 * `blockCommands.ts` beside the rest of INSERT.
 */

/** The tag a definition asks for, uppercased and trimmed — names compare that way. */
export const normalizeTag = (raw: string): string => raw.trim().toUpperCase();

/** Why this tag will not do, or null. */
export function tagProblem(raw: string): string | null {
  const tag = raw.trim();
  if (!tag) return t("attr.validate.tagRequired");
  // Spaces would make a tag unquotable in every surface that lists them, and the
  // one thing a tag has to be is sayable at a prompt.
  if (/\s/.test(tag)) return t("attr.validate.tagNoSpaces");
  return null;
}

/**
 * ATTDEF — author a placeholder (spec.md §7.4).
 *
 * A tag, a default value, and a position: the text is placed exactly as TEXT
 * places one, at the current style and height, and from that moment it is an
 * ordinary text in every way that matters — it moves, rotates, scales, plots and
 * takes a mask. What makes it a placeholder is the tag, and BLOCK sweeps it into a
 * definition like any other entity.
 *
 * ⚠ It draws its TAG rather than its default value while it sits loose in the
 * drawing (`asAuthored`), because a placeholder that looked like ordinary text is
 * one a drafter cannot tell from ordinary text at the moment they are deciding
 * what to put in a block.
 */
export const attDefCommand: CommandDef = {
  id: "block.attdef",
  title: "Define Attribute",
  aliases: ["attdef", "att"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.attributeDefinition");

    const tagRes = await ctx.getString({
      prompt: t("att.prompt.tag"),
      validate: tagProblem,
    });
    if (tagRes.kind !== "string") return;
    const tag = normalizeTag(tagRes.value);

    const valueRes = await ctx.getString({
      prompt: t("att.prompt.defaultValue", { tag }),
      defaultValue: tag,
    });
    if (valueRes.kind !== "string") return;

    // §7.4's MODES, asked after the value because three of the four are about
    // what happens to that value and the fourth is about whether it is seen.
    const modes = await askAttributeModes(ctx);
    if (!modes) return;

    // The CURRENT text style and height, read exactly where TEXT reads them (§8.2)
    // — an attribute is a text, and one authored beside a label should not come out
    // a different size from it.
    const drafting = useSettingsStore.getState().drafting;
    const styleId = drafting.textStyle;
    const style = ctx.drawing.textStyle(styleId);
    // A style with a fixed height owns it, exactly as TEXT has it — that is the
    // entire point of setting one.
    const height = style.height > 0 ? style.height : drafting.textHeight;

    const at = await ctx.getPoint({
      prompt: t("att.prompt.placement", { tag }),
      onPreview: (p, ghost) => ghost.marker(p),
    });
    if (at.kind !== "point") return;

    const text: TextEntity = makeText(
      ctx.nextId(),
      at.point,
      valueRes.value,
      height,
      ctx.drawing.activeLayer,
      { styleId, tag, ...modes },
    );
    ctx.commit([text], "Attribute definition");
    ctx.echo(
      t("att.echo.defined", {
        tag,
        height: fmtLen(height),
        value: valueRes.value,
        willDo: insertWillDo(modes, valueRes.value),
      }),
    );
    // The modes are said back only when there ARE any, so the ordinary case
    // stays one line.
    if (modes.attMode || modes.attInvisible) ctx.echo(modeSummaryMessage(modes));
  },
};

/**
 * ATTEDIT — change one reference's values (spec.md §7.4).
 *
 * The per-instance half made editable: pick a reference, and it asks for each tag
 * its definition declares, showing the current value as the default so Enter
 * keeps it. A reference whose definition has no placeholders says so rather than
 * asking nothing and looking broken.
 *
 * ⚠ It edits the SELECTED reference and not the definition, which is the whole
 * point of an attribute: the geometry is shared and the value is not. Changing
 * every instance means editing the definition's default and is a different job.
 */
export const attEditCommand: CommandDef = {
  id: "block.attedit",
  title: "Edit Attributes",
  aliases: ["attedit", "ate", "eattedit"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("att.prompt.selectRef"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;

    const refs = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is BlockRefEntity => e?.type === "blockref");
    if (!refs.length) {
      ctx.echo(t("att.refuse.notABlockRef"), "error");
      return;
    }
    // ONE reference, and it says which: values are per-instance, so editing four
    // at once would ask one question and answer it four times — which is exactly
    // the thing attributes exist not to do.
    const ref = refs[0];
    if (refs.length > 1) {
      ctx.echo(tPlural("att.echo.editingFirst", refs.length));
    }
    const def = ctx.drawing.block(ref.definitionId);
    if (!def) {
      ctx.echo(t("att.refuse.definitionMissing"), "error");
      return;
    }
    const asked = attributeDefsOf(def);
    if (!asked.length) {
      ctx.echo(t("att.refuse.noAttributes", { name: def.name }), "error");
      return;
    }
    // §7.4's CONSTANT tags are named rather than silently skipped. A drafter who
    // expects to be asked for PART_NO and is not has to be told why here, at the
    // moment it does not happen — the fix is the DEFINITION, and no amount of
    // re-running ATTEDIT will reveal that.
    const fixed = asked.filter((a) => a.mode === "constant");
    if (fixed.length) {
      ctx.echo(
        tPlural("att.echo.constantTags", fixed.length, {
          tags: fixed.map((a) => a.tag).join(", "),
        }),
      );
    }
    if (fixed.length === asked.length) {
      ctx.echo(t("att.refuse.allConstant", { name: def.name }), "error");
      return;
    }

    const values = await askAttributes(ctx, asked, ref.attributes, "edit");
    if (!values) return;
    ctx.modify([ref], [{ ...ref, attributes: values }], "Edit attributes");
    ctx.echo(
      t("att.echo.edited", {
        name: def.name,
        pairs: asked
          .filter((a) => a.mode !== "constant")
          .map((a) => `${a.tag} = "${values[a.tag] ?? a.value}"`)
          .join(", "),
      }),
    );
  },
};

/**
 * Ask for one value per tag, defaulting to what is already there.
 *
 * Shared by ATTEDIT and INSERT because it is the same question in both places, and
 * because the two would otherwise differ in the small ways that matter: which
 * value Enter takes, and whether an unanswered tag is stored at all. Returns null
 * when the drafter cancels — a half-answered set is not a set.
 *
 * The CURRENT value wins over the definition's default, so re-editing a reference
 * shows what it says now rather than what it was born with.
 */
export async function askAttributes(
  ctx: CommandContext,
  asked: readonly AttributeDef[],
  current: Record<string, string> | undefined,
  phase: "insert" | "edit",
): Promise<Record<string, string> | null> {
  const out: Record<string, string> = {};
  for (const a of asked) {
    // §7.4's CONSTANT: never asked, anywhere, and never stored. The substitution
    // ignores a stored value for a constant tag anyway, so writing one here
    // would be writing a field nothing reads.
    if (a.mode === "constant") continue;

    const now = current?.[a.tag] ?? a.value;

    // §7.4's PRESET: not asked while PLACING — the point of the mode is a symbol
    // that goes down without a conversation — but asked by ATTEDIT, which is
    // what distinguishes it from Constant. A preset that could never be edited
    // would be Constant spelled differently.
    if (a.mode === "preset" && phase === "insert") {
      if (now !== a.value) out[a.tag] = now;
      continue;
    }

    const res = await ctx.getString({
      prompt: t("att.prompt.value", { tag: a.tag, current: now }),
      defaultValue: now,
    });
    if (res.kind === "cancelled") return null;
    let value = res.kind === "string" ? res.value : now;

    // §7.4's VERIFY: asked twice while PLACING. The second question is the whole
    // mode — a tag a drafter mistypes on a hundred door schedules is worth one
    // extra Enter — and it offers what was just given, so confirming is that
    // Enter and correcting is retyping. Not repeated in ATTEDIT: there the
    // drafter is looking at the value they are changing, which is what the
    // second prompt exists to make them do.
    if (a.mode === "verify" && phase === "insert") {
      const again = await ctx.getString({
        prompt: t("att.prompt.verify", { tag: a.tag, value }),
        defaultValue: value,
      });
      if (again.kind === "cancelled") return null;
      if (again.kind === "string") value = again.value;
    }

    // Only what DIFFERS from the definition's default is stored, so a reference
    // that takes every default carries no map and a drawing that uses attributes
    // without changing them is byte-identical to one that has none.
    if (value !== a.value) out[a.tag] = value;
  }
  return out;
}

/**
 * What ATTDEF promises INSERT will do, which depends on the modes just chosen.
 *
 * ⚠ **This sentence said "INSERT then asks for its value" unconditionally**, and
 * on a Constant tag that is simply untrue — the whole of what Constant means is
 * that INSERT does not ask. Found by driving it: the modes echoed `Constant=Y`
 * on the line below a sentence promising a prompt that would never come. A
 * message that contradicts the setting a drafter just chose is worse than no
 * message, because it is the one they will believe.
 *
 * The INVISIBLE half is said too, and separately, because it is the surprise
 * that has no prompt to reveal it: a drafter who hides a tag and then cannot see
 * it in the block has nothing on screen connecting the two.
 */
function insertWillDo(modes: AttributeModes, value: string): string {
  // ⚠ Branch on the KEY, not on the call. INSERT and ATTEDIT are TYPED command
  // names and stay canonical inside these sentences.
  const seen = modes.attInvisible ? t("att.willDo.invisible") : "";
  const key =
    modes.attMode === "constant"
      ? "att.willDo.constant"
      : modes.attMode === "preset"
        ? "att.willDo.preset"
        : modes.attMode === "verify"
          ? "att.willDo.verify"
          : "att.willDo.normal";
  return `${t(key, { value })}${seen}`;
}

/**
 * How §7.4's modes read at a prompt: `Invisible=Y Constant=N Verify=N Preset=N`.
 *
 * The conventional `-ATTDEF` opens with exactly this line, and the familiarity
 * principle is the reason to keep it. It is ECHOED rather than written into the
 * prompt text, because a prompt that carries its own list renders it twice
 * beside the keywords the request already supplies — the trap
 * `promptKeywordSweep.test.ts` is a gate over.
 */
export const modeSummaryMessage = (m: AttributeModes): string => {
  // ⚠⚠ The labels were built by CAPITALISING the stored token — `constant` →
  // `Constant` — so a stored value was reaching the screen. They are keyed now.
  // ⚠ The KEYWORDS a drafter types stay canonical; these are the same words
  // READ, and they diverge the moment French is on.
  // ⚠ `Y`/`N` stay canonical: the conventional `-ATTDEF` opens with exactly this line.
  // ⚠ The four keys are written OUT rather than built as `att.mode.${k}`. A
  // templated key has no literal in source, so `i18n.test.ts`'s orphan sweep
  // cannot see it — and adding a prefix to its TEMPLATED list to buy silence is
  // a hole its own header warns against. Same call the DRAWORDER slice made.
  const label = { constant: "att.mode.constant", verify: "att.mode.verify", preset: "att.mode.preset" } as const;
  const flags = [
    `${t("att.mode.invisible")}=${m.attInvisible ? "Y" : "N"}`,
    ...MODE_KEYS.map((k) => `${t(label[k])}=${m.attMode === k ? "Y" : "N"}`),
  ];
  return t("att.mode.summary", { modes: flags.join(" ") });
};

/** The three mutually exclusive ones, in the conventional order. */
const MODE_KEYS = ["constant", "verify", "preset"] as const;

export interface AttributeModes {
  attMode?: "constant" | "preset" | "verify";
  attInvisible?: boolean;
}

/**
 * Toggle §7.4's modes until the drafter is done.
 *
 * A LOOP rather than one question, because Invisible combines with any of the
 * other three and a single keyword prompt cannot express a combination. Other
 * CAD programs do the same, which means a drafter who has met `-ATTDEF`
 * already knows this.
 *
 * ⚠ **Choosing one of Constant/Verify/Preset CLEARS the other two**, and choosing
 * the one already set clears it — they are three answers to one question (see
 * `TextEntity.attMode`), so a set is not a set of three booleans. Invisible is a
 * plain toggle beside them because it answers a different question.
 *
 * Returns null on cancel, so ATTDEF abandons rather than authoring a placeholder
 * with modes the drafter was in the middle of choosing.
 */
export async function askAttributeModes(ctx: CommandContext): Promise<AttributeModes | null> {
  const modes: AttributeModes = {};
  for (;;) {
    ctx.echo(modeSummaryMessage(modes));
    const res = await ctx.getString({
      prompt: t("att.prompt.modeToggle"),
      // ⚠ **Done IS in the keyword list as well as being the default**, and that
      // looked wrong until it was checked: `<Done> [Invisible/…/Done]` offers one
      // answer twice. Fourteen other commands do exactly this — `Layout <Set>
      // [New/Set/Delete]` — so it is the HOUSE STYLE and the conventional one, and
      // §10.2 is the reason it earns its keep: keywords are CLICKABLE, so a default
      // that is only a default can be taken by Enter and by nothing else. Taking it
      // out of the list would leave this loop with no way out a mouse can reach.
      keywords: ["Invisible", "Constant", "Verify", "Preset", "Done"],
      defaultValue: "Done",
    });
    if (res.kind === "cancelled") return null;
    const answer = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
    if (!answer || answer.startsWith("d")) return modes;
    if (answer.startsWith("i")) {
      if (modes.attInvisible) delete modes.attInvisible;
      else modes.attInvisible = true;
      continue;
    }
    const picked = MODE_KEYS.find((k) => k.startsWith(answer[0]));
    if (!picked) {
      ctx.echo(t("att.refuse.notAMode", { answer }), "error");
      continue;
    }
    if (modes.attMode === picked) delete modes.attMode;
    else modes.attMode = picked;
  }
}

/**
 * ATTEXT — §7.4's ATTRIBUTE EXTRACTION, to a CSV file.
 *
 * The point of per-instance values at scale: two hundred door tags become a
 * schedule. `attributeExtract.ts` holds the rules and the argument, including
 * why §7.4's "this is §17's territory" was wrong and why "to a table" is still
 * a gap.
 *
 * ⚠ **Refused BEFORE the file dialog**, on `STLOUT`'s terms: an empty CSV is a
 * worse answer than no file, and finding that out at the save prompt wastes the
 * drafter's decision about where to put it.
 */
export const attExtCommand: CommandDef = {
  id: "block.attext",
  title: "Extract Attributes",
  aliases: ["attext"],

  unavailable: needsAttributedReference,

  async run(ctx) {
    if (blocked(attExtCommand, ctx)) return;

    const sel = await ctx.getSelection({
      prompt: t("att.prompt.selectToExtract"),
      useExisting: true,
    });
    if (sel.kind === "cancelled") return;

    // An empty answer means ALL, which is what a drafter asking for a schedule
    // means and is the one place a selection prompt's Enter should not simply
    // cancel: extracting the schedule is the common case, and asking them to
    // type ALL to get it would be ceremony.
    //
    // ⚠⚠ **ALL is MODEL SPACE, whichever tab is showing — the ruling of
    // 2026-09-23: model space only, and say so.** This said "the whole drawing"
    // and read `all()`, the ACTIVE space: from a sheet it extracted the title
    // block and none of the doors. The whole drawing would be the other wrong
    // answer — a door schedule would gain the title block's rows and columns.
    // Said on every ALL run (`att.echo.modelSpaceOnly`); a sheet's references
    // are still extracted by SELECTING them.
    const everything = !sel.ids.length;
    const chosen = everything
      ? [...ctx.drawing.modelSpace().all()]
      : sel.ids.map((id) => ctx.drawing.get(id)).filter((e): e is Entity => e !== undefined);

    const result = extractAttributes(chosen, (id) => ctx.drawing.block(id));
    if (!result.rows.length) {
      ctx.echo(
        t(sel.ids.length ? "att.refuse.noneHaveAttributes" : "att.refuse.nothingToExtract"),
        "error",
      );
      return;
    }

    // §8.12 closed this section's last named gap: extraction "to a TABLE" beside
    // "to a file". The rows and columns are the same either way — the extractor
    // was already producing exactly what a table needs — so the question here is
    // only WHERE the schedule goes.
    //
    // ⚠ **File is the DEFAULT**, and that is not inertia: it is what `ATTEXT`
    // has always done, and a command that silently changed where its output went
    // would be the worst kind of surprise for the drafter who already uses it.
    const where = await ctx.getString({
      prompt: t("att.prompt.extractTo"),
      keywords: ["File", "Table"],
      defaultValue: "File",
      validate: (v) => (/^(f|file|t|table)$/i.test(v.trim()) ? null : t("attext.validate.format")),
    });
    if (where.kind === "cancelled") return;
    const whereTo = (where.kind === "keyword" ? where.keyword : where.value).trim().toLowerCase();

    if (whereTo.startsWith("t")) {
      const at = await ctx.getPoint({ prompt: t("att.prompt.scheduleCorner") });
      if (at.kind !== "point") return;

      // ⚠ **A ONE-TIME PASTE**, stated in §8.12 as the narrowing it is. A table
      // that regenerated when a tag changed is geometry depending on data, which
      // is §17's node graph by another name — and §17.1's founding decision is
      // that there is not a second dependency graph. Re-running ATTEXT is how a
      // schedule is brought up to date until §17.6 exists.
      const rows = [
        result.columns,
        ...result.rows.map((r) => [
          r.block,
          r.handle,
          ...result.columns.slice(2).map((tag) => r.values[tag] ?? ""),
        ]),
      ];
      const empty = makeTable(ctx.nextId(), at.point, rows[0].length, rows.length, ctx.drawing.activeLayer, {
        // No TITLE row: the extractor produces a header and its data, and a title
        // would be an empty row at the top for a drafter to notice and delete.
        // The header IS the first row it produces, so the tier is switched on and
        // nothing is inserted.
        hasTitle: false,
        hasHeader: true,
      });
      const table = fitColumns(
        withCells(empty, rows),
        ctx.drawing.tableStyleFor(empty),
        (text, height, id) => textAdvance(text, height, ctx.drawing.textStyle(id)),
      );
      ctx.commit([table], "Extract to table");
      ctx.echo(
        tPlural("att.echo.extractedTable", result.rows.length, {
          columns: result.columns.length,
          names: result.columns.join(", "),
        }),
      );
      if (everything) ctx.echo(t("att.echo.modelSpaceOnly"));
      if (result.skipped) {
        ctx.echo(tPlural("att.echo.skipped", result.skipped));
      }
      return;
    }

    const path = await pickSaveAs(`${exportBaseName(ctx.drawing)}-attributes.csv`, "CSV", "csv");
    if (!path) return;
    try {
      // `.amdr` stripped first, on `STLOUT`'s terms: the browser preview's save
      // picker once answered a fixed `dev-preview.amdr` (retired in W2), and
      // appending to it produced `dev-preview.amdr.csv`. Kept as insurance.
      const base = path.replace(/\.amdr$/i, "");
      await writeTextFile(/\.csv$/i.test(base) ? base : `${base}.csv`, result.text);
    } catch (err) {
      ctx.echo(t("att.refuse.extractFailed", { error: errorText(err) }), "error");
      return;
    }

    ctx.echo(
      tPlural("att.echo.extractedFile", result.rows.length, {
        columns: result.columns.length - 2,
        names: result.columns.slice(2).join(", "),
      }),
    );
    if (everything) ctx.echo(t("att.echo.modelSpaceOnly"));
    // Counted rather than listed, and only when it happened: a drafter who
    // selected forty symbols and got twelve rows needs to know the other
    // twenty-eight had nothing to give rather than that the export failed.
    if (result.skipped) {
      ctx.echo(tPlural("att.echo.skipped", result.skipped));
    }
  },
};
