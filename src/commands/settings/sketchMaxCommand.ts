import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import {
  MAX_SKETCH_VERTICES,
  MAX_SKETCH_VERTICES_SETTING,
  MIN_SKETCH_VERTICES_SETTING,
} from "../../engine/geometry/sketchTrail";

/**
 * SKETCHMAX (spec.md §5.15) — the most vertices one freehand stroke keeps.
 *
 * ⚠ **This was a bare constant with a comment saying it should never be one of
 * these** — "a property of the editor, not a preference". It was asked whether it
 * was adjustable, which is the question that made the argument fall over: the
 * cap never REFUSES anything, so raising it risks nothing; the increment is
 * already a drafter-facing knob over the same quantity; and a dense contour on
 * a large site plan is a real reason to want more than a thousand.
 *
 * ⚠ **A command as well as a settings row, because every row carries one**
 * (§11.1). The panel is a VIEW of the same store this writes, not a second
 * surface — which is the whole argument for the panel being allowed to exist.
 *
 * ⚠ **Other CAD programs have no equivalent, so there is no name to be familiar
 * with.** `SKETCHINC` is their RECORD INCREMENT, which Draft asks at every run
 * instead; naming this one `SKETCHINC` would hand a drafter who knows other CAD
 * programs a command that does something else, which is worse than an
 * unfamiliar name.
 */
export const sketchMaxCommand: CommandDef = {
  id: "settings.sketchmax",
  title: "Sketch Vertex Limit",
  aliases: ["sketchmax"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.sketchMaxVertices;

    const res = await ctx.getValue({
      prompt: t("sketchmax.prompt.limit", { current }),
      defaultValue: current,
      /**
       * ⚠ Bounded at BOTH ends and refused rather than clamped, the rule
       * `GRIDUNIT` follows: a drafter who typed a number meant it, and silently
       * being given a different one is how a setting comes to be mistrusted.
       * The floor is where a stroke stops being a record of anything; the
       * ceiling is where a polyline stops being something the rest of the
       * application can carry.
       */
      validate: (v) =>
        Number.isInteger(v) &&
        v >= MIN_SKETCH_VERTICES_SETTING &&
        v <= MAX_SKETCH_VERTICES_SETTING
          ? null
          : t("sketchmax.validate.range", {
              min: MIN_SKETCH_VERTICES_SETTING,
              max: MAX_SKETCH_VERTICES_SETTING,
            }),
    });
    if (res.kind !== "value") return;

    store.setDrafting({ sketchMaxVertices: res.value });
    /**
     * ⚠ It says what the number COSTS above the default rather than only
     * confirming it. A drafter who sets 20000 gets a stroke that records
     * faithfully and cannot be grip-edited, and finding that out by trying to
     * drag a vertex is the worst moment to find it out.
     */
    // ⚠ if/else rather than a ternary INSIDE the call, so the echo inventory's
    // detector — which reads the call's first token — can see both are keyed.
    // Writing it the other way would put this file on a list that only shrinks.
    if (res.value > MAX_SKETCH_VERTICES) {
      ctx.echo(t("sketchmax.echo.setHigh", { value: res.value }));
    } else {
      ctx.echo(t("sketchmax.echo.set", { value: res.value }));
    }
  },
};
