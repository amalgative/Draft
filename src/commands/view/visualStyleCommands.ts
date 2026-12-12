import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import {
  visualStyleLabel,
  parseVisualStyle,
  type VisualStyle,
} from "../../engine/render3d/visualStyle";
import { useSettingsStore } from "../../state/settingsStore";
import { paneStyle, setPaneStyle, styleRefusedFor2d, styleTarget } from "../../engine/render3d/paneStyle";
import { openPaneCount } from "../../engine/render3d/currentView";
import type { CommandDef } from "../types";

/**
 * VS and HIDE — the visual style of the 3D pane (spec.md §16.7).
 *
 * Both go through one setter, so the two commands, VIEW's restore of a named
 * view (§16.4), the pane and the style widget cannot end up disagreeing about
 * what is current. That is the same reasoning
 * §4.6's right-click menu already follows: one descriptor, several ways in.
 */
export function applyVisualStyle(style: VisualStyle, paneId = styleTarget()): string {
  // §16.18: the ACTIVE pane's style, not every pane's. The elevations of a
  // four-up want Wireframe while the isometric wants Shaded, which is the whole
  // reason to look at all four at once.
  setPaneStyle(paneId, style);
  // AND the store, which is now the default a pane opens with rather than "the
  // current style". Two reasons, and both are rules this project already has:
  // §11.1 requires every settings field to be writable by a COMMAND, and a
  // drafter who works in Shaded wants the next pane they open to be Shaded.
  // A pane captures this when it opens (`initPaneStyle`), so writing it here
  // cannot reach back into a pane that is already showing something else.
  useSettingsStore.getState().setDrafting({ visualStyle: style });
  // The pane rebuilds on this — the edge set differs per style, so it is not a
  // material change alone — and the event names the pane, so the other three do
  // not repaint into a style nobody chose for them.
  bus.emit("view3d:style", { paneId, style });
  return visualStyleLabel(style);
}

/**
 * The keyword list. Every entry starts with a DIFFERENT letter, which is a
 * requirement rather than a nicety: §10's keyword matcher resolves typed text by
 * prefix, so "Shaded" and "ShadedEdges" would make `s`, `sh` and `sha` all
 * ambiguous — and those are exactly what a drafter types. Naming the fifth one
 * `Edges` costs a word of clarity in the bracket list and buys a single
 * keystroke that works; the echo below says the full name from §16.7 anyway.
 */
const KEYWORDS = ["Wireframe", "Hidden", "Shaded", "Edges", "Xray"];

const FROM_KEYWORD: Record<string, VisualStyle> = {
  Wireframe: "wireframe",
  Hidden: "hidden",
  Shaded: "shaded",
  Edges: "shadedEdges",
  Xray: "xray",
};

export const visualStyleCommand: CommandDef = {
  id: "view.visualStyle",
  title: "Visual Style",
  aliases: ["visualstyle", "vscurrent", "vs"],
  transparent: true,

  async run(ctx) {
    // ⚠ The 2D pane has the border: there is no style to set there, and the
    // last 3D pane is not the one the drafter is in (`styleRefusedFor2d`).
    if (styleRefusedFor2d(ctx.drawing.id)) {
      ctx.refuse(t("visualStyle.refuse.drawingPane"));
      return;
    }
    // The style of the pane this will CHANGE, which is the active one — not the
    // store's default. A prompt offering the default while about to change a
    // pane showing something else would advertise the wrong <current>.
    const target = styleTarget(ctx.drawing.id);
    const current =
      paneStyle(target) ?? useSettingsStore.getState().drafting.visualStyle;
    const res = await ctx.getValue({
      prompt: t("visualStyle.prompt.which", { current: visualStyleLabel(current) }),
      keywords: KEYWORDS,
    });
    // Enter on an empty prompt keeps the current style and says so, rather than
    // reading as a cancel — the prompt advertises a default, so Enter has to
    // mean something (spec.md §4.2).
    if (res.kind === "cancelled") return;

    const next =
      res.kind === "keyword"
        ? (FROM_KEYWORD[res.keyword] ?? parseVisualStyle(res.keyword))
        : current;
    if (!next) return;

    // Said out loud rather than left to be discovered: §16.7 makes Wireframe
    // what the 2D pane shows, full stop, so a style is a property of the 3D pane
    // and choosing one with no pane open reaches nobody.
    // Which pane it changed is worth saying once there can be four of them, and
    // saying nothing about it in a four-up would make the one that did not change
    // look broken.
    const label = applyVisualStyle(next, target);
    ctx.echo(
      t(openPaneCount() > 1 ? "visualStyle.echo.activePane" : "visualStyle.echo.onlyPane", {
        style: label,
      }),
    );
  },
};

/**
 * HIDE — the traditional one-shot hidden-line view (spec.md §15's `HI`).
 *
 * In other CAD programs it is a one-off regeneration that the next command undoes.
 * Here it sets the Hidden style and stays, because §16.7 makes hidden-line a STYLE
 * rather than an operation, and a mode that silently reverted would be the more
 * surprising of the two behaviours in a pane you orbit continuously.
 */
export const hideCommand: CommandDef = {
  id: "view.hide",
  title: "Hide",
  aliases: ["hide", "hi"],
  transparent: true,

  async run(ctx) {
    if (styleRefusedFor2d(ctx.drawing.id)) {
      ctx.refuse(t("visualStyle.refuse.drawingPane"));
      return;
    }
    applyVisualStyle("hidden", styleTarget(ctx.drawing.id));
    ctx.echo(t("visualStyle.echo.hidden"));
  },
};
