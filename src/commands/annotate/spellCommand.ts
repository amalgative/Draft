import {
  applySpellReplacement,
  collectSpellTargets,
  findSpellingIssues,
  readSpellTargetText,
} from "../../engine/text/spellCheck";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * SPELL — check spelling across annotation text, dimension overrides,
 * table cells, and block attributes.
 */
export const spellCommand: CommandDef = {
  id: "annotate.spell",
  title: "Spell Check",
  aliases: ["spell", "sp"],

  async run(ctx) {
    const scopeIds = ctx.drawing.selected.size > 0 ? ctx.drawing.selected : undefined;
    const targets = collectSpellTargets(ctx.drawing, scopeIds);

    if (targets.length === 0) {
      ctx.echo(t("spell.echo.noText"), "info");
      return;
    }

    const ignored = new Set<string>();
    const changeAllMap = new Map<string, string>();
    let corrections = 0;
    let issuesFound = 0;
    let stopped = false;

    for (const target of targets) {
      if (stopped) break;
      let offsetDelta = 0;
      const initialIssues = findSpellingIssues(target.text, { customIgnore: ignored });
      for (const issue of initialIssues) {
        const lower = issue.word.toLowerCase();
        if (ignored.has(lower)) continue;

        const autoRep = changeAllMap.get(lower);
        const start = issue.start + offsetDelta;
        const end = issue.end + offsetDelta;

        if (autoRep !== undefined) {
          issuesFound++;
          const updated = applySpellReplacement(ctx.drawing, target, start, end, autoRep, ctx.history);
          if (updated !== null) {
            offsetDelta += autoRep.length - (end - start);
            corrections++;
          }
          continue;
        }

        issuesFound++;
        const liveText = readSpellTargetText(ctx.drawing, target) ?? target.text;
        const sugList = issue.suggestions;
        const sugDisplay = sugList.length
          ? sugList.map((s, i) => `${i + 1}: ${s}`).join("  ")
          : t("spell.echo.noSuggestions");

        ctx.echo(
          t("spell.echo.misspelled", {
            label: target.label,
            word: issue.word,
            context: liveText,
          }),
          "info",
        );
        ctx.echo(t("spell.echo.suggestions", { list: sugDisplay }), "info");

        const answer = await ctx.getString({
          prompt: t("spell.prompt.action"),
          defaultValue: "",
        });
        if (answer.kind === "cancelled") {
          stopped = true;
          break;
        }

        const trimmed = (answer.kind === "string" ? answer.value : answer.keyword).trim();
        const kw = trimmed.toLowerCase();
        if (kw === "" || kw === "i" || kw === "ignore") {
          continue;
        }
        if (kw === "ia" || kw === "ignoreall" || kw === "ignore all") {
          ignored.add(lower);
          continue;
        }
        if (kw === "s" || kw === "stop" || kw === "done") {
          stopped = true;
          break;
        }

        let replacement: string | null = null;
        let applyAll = false;

        if (/^[1-9]$/.test(trimmed)) {
          const idx = Number(trimmed) - 1;
          if (idx < sugList.length) replacement = sugList[idx]!;
        } else if (kw === "c" || kw === "change") {
          if (sugList.length > 0) {
            replacement = sugList[0]!;
          } else {
            const custom = await ctx.getString({ prompt: t("spell.prompt.replacement") });
            if (custom.kind === "string" && custom.value.trim()) replacement = custom.value.trim();
          }
        } else if (kw === "ca" || kw === "changeall" || kw === "change all") {
          applyAll = true;
          if (sugList.length > 0) {
            replacement = sugList[0]!;
          } else {
            const custom = await ctx.getString({ prompt: t("spell.prompt.replacement") });
            if (custom.kind === "string" && custom.value.trim()) replacement = custom.value.trim();
          }
        } else {
          replacement = trimmed;
        }

        if (replacement) {
          if (applyAll) changeAllMap.set(lower, replacement);
          const updated = applySpellReplacement(
            ctx.drawing,
            target,
            start,
            end,
            replacement,
            ctx.history,
          );
          if (updated !== null) {
            offsetDelta += replacement.length - (end - start);
            corrections++;
          }
        }
      }
    }

    if (issuesFound === 0) {
      ctx.echo(t("spell.echo.completeClean", { checked: targets.length }), "info");
    } else {
      ctx.echo(
        t("spell.echo.completeFixed", {
          checked: targets.length,
          issues: issuesFound,
          fixed: corrections,
        }),
        "info",
      );
    }
  },
};
