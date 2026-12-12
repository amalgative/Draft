import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import {
  DEFAULT_ARRANGEMENT,
  VPORT_ARRANGEMENTS,
  vportLayout,
  type VportArrangement,
} from "../../engine/render3d/viewports";

/**
 * VPORTS — one pane, or §16.18's four-up (spec.md §16.18).
 *
 * **The Top pane is the 2D pane**, which §16.18 records as forced rather than
 * chosen: it is the only pane §5–§8 can draw in, and its fixed top-down camera
 * is what keeps every hit-test, exporter, grip and snap unchanged by 3D's
 * arrival. The other three are 3D panes at preset views.
 *
 * A COMMAND rather than a menu item, per §11.1's first line — and it carries the
 * ARRANGEMENT setting too, for the reason `VIEWTRANS` exists: a setting with
 * nowhere to set it is the "mechanism built and unreachable" mistake this
 * project has recorded three times.
 */
const ARRANGEMENT_KEYWORDS: Record<string, VportArrangement> = {
  Third: "third-angle",
  First: "first-angle",
  Reading: "reading",
};

/**
 * ⚠ Keys, resolved at call time. A `Record<…, string>` built here would freeze
 * the language at module load — the same trap `panelCommands` had.
 */
const ARRANGEMENT_KEY: Record<VportArrangement, StringKey> = {
  "third-angle": "vports.arrangement.thirdAngle",
  "first-angle": "vports.arrangement.firstAngle",
  reading: "vports.arrangement.reading",
};

/** What a drafter READS for an arrangement, in the active language. */
const arrangementLabel = (a: VportArrangement): string => t(ARRANGEMENT_KEY[a]);

export const vportsCommand: CommandDef = {
  id: "view.vports",
  title: "Viewports",
  aliases: ["vports", "viewports"],

  async run(ctx) {
    const arrangement =
      useSettingsStore.getState().drafting.vportArrangement ?? DEFAULT_ARRANGEMENT;

    const res = await ctx.getString({
      // ⚠ The hand-written list said `[1/4]` and the real keywords are
      // `[1/4/Arrangement]`, so the prompt both doubled the list AND disagreed
      // with itself about what it accepted.
      prompt: t("vports.prompt.configuration"),
      keywords: ["1", "4", "Arrangement"],
      defaultValue: "4",
    });
    if (res.kind === "cancelled") return;

    const choice = res.kind === "keyword" ? res.keyword : res.value.trim();

    if (choice === "Arrangement") {
      ctx.echo(t("vports.echo.arrangementIs", { arrangement: arrangementLabel(arrangement) }));
      const pick = await ctx.getString({
        prompt: t("vports.prompt.arrangement"),
        keywords: Object.keys(ARRANGEMENT_KEYWORDS),
      });
      if (pick.kind !== "keyword") return;
      const next = ARRANGEMENT_KEYWORDS[pick.keyword];
      useSettingsStore.getState().setDrafting({ vportArrangement: next });
      // Re-laid out immediately when a four-up is already open, because a
      // setting whose effect waits for the next command is one a drafter cannot
      // tell they changed.
      bus.emit("vports:apply", { count: 4, arrangement: next, onlyIfOpen: true });
      ctx.echo(t("vports.echo.arrangementSet", { arrangement: arrangementLabel(next) }));
      return;
    }

    if (choice === "1") {
      bus.emit("vports:apply", { count: 1, arrangement, onlyIfOpen: false });
      ctx.echo(t("vports.echo.one"));
      return;
    }

    if (choice !== "4") {
      // Two and three splits are the same mechanism with a different
      // arrangement, and §16.18 does not specify them until asked for. Saying
      // that beats a silent no-op.
      ctx.echo(
        t("vports.refuse.onlyOneAndFour", { choice }),
        "error",
      );
      return;
    }

    bus.emit("vports:apply", { count: 4, arrangement, onlyIfOpen: false });
    const layout = vportLayout(arrangement);
    ctx.echo(
      t("vports.echo.four", {
        arrangement: arrangementLabel(arrangement),
        quadrant: quadrantName(layout),
      }),
    );
  },
};

/** Where the drawing pane ended up, in words a drafter can check against. */
function quadrantName(layout: ReturnType<typeof vportLayout>): string {
  const keys: Record<string, StringKey> = {
    topLeft: "vports.quadrant.topLeft",
    topRight: "vports.quadrant.topRight",
    bottomLeft: "vports.quadrant.bottomLeft",
    bottomRight: "vports.quadrant.bottomRight",
  };
  const found = Object.entries(layout).find(([, v]) => v === "drawing");
  return found ? t(keys[found[0]]) : t("vports.quadrant.notShown");
}

export { ARRANGEMENT_KEYWORDS, arrangementLabel, VPORT_ARRANGEMENTS };
