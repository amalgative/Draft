import type { Drawing } from "../../engine/scene/drawing";
import type { ViewportEntity } from "../../engine/scene/entity";
import type { Layout } from "../../engine/scene/layout";
import { PRESET_VIEWS, type PresetView } from "../../engine/render3d/views";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registry";
import { runGesture, type GestureOutcome } from "../../commands/gesture";
import {
  THREE_ARRANGEMENTS,
  TWO_ARRANGEMENTS,
  type ViewportArrangement,
} from "../../engine/scene/viewportArrangement";

/**
 * The Sheet panel's DECISIONS, apart from its React (added 2026-10-06).
 *
 * ⚠⚠ **Every change the panel makes is a REGISTERED COMMAND with its answers
 * filled in** — `runGesture`, the node graph's door (§17.7). VPSCALE, VPLOCK,
 * MVIEW, VPLAYER, VPCLIP, VPVIEW, ERASE, PAGESETUP and PLOTSTYLE each still
 * validate, refuse, echo, write the version log and make ONE undo step, exactly
 * as when typed. **The panel decides only what the answers are.** A panel that
 * edited the viewport itself would be a second VPLAYER — one that wrote no
 * version-log entry, which is what the Layers panel's VP column does today
 * (`historyFor(...).execute(ModifyEntitiesCommand)` reaches undo and nothing
 * else; `CommandSession.record` is where the version log is written).
 */

/** The sheet's viewports, in the order they were made — the order the panel numbers them. */
export function viewportsOf(layout: Layout): ViewportEntity[] {
  return [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
}

/**
 * The CREATE menu: what each choice answers MVIEW with.
 *
 * ⚠ The answers are the conventional typed words (`Fit`, `2`, `Vertical`…), which is
 * the point: a drafter who watches the command line sees exactly what they
 * would have typed.
 */
export const CREATE_CHOICES = {
  fit: ["Fit"],
  twoVertical: ["2", "Vertical", "Fit"],
  twoHorizontal: ["2", "Horizontal", "Fit"],
  threeRight: ["3", "Right", "Fit"],
  threeLeft: ["3", "Left", "Fit"],
  threeAbove: ["3", "Above", "Fit"],
  threeBelow: ["3", "Below", "Fit"],
  threeHorizontal: ["3", "Horizontal", "Fit"],
  threeVertical: ["3", "Vertical", "Fit"],
  four: ["4", "Fit"],
} as const satisfies Record<string, readonly string[]>;

export type CreateChoice = keyof typeof CREATE_CHOICES;

/**
 * Which preset a create choice IS, read from the very words it types into MVIEW
 * (added 2026-10-19 for the Add… icons, which `arrangeViewports` draws from this).
 *
 * ⚠ Read from `CREATE_CHOICES` rather than written beside it: a second table
 * saying "twoVertical is 2 Vertical" would be a second thing to change when the
 * words change. And it THROWS on words MVIEW would not take, so a choice edited
 * into something the command refuses breaks the panel's test, not a drafter's
 * sheet. `sheetPanelIcons.test.tsx` also runs MVIEW with the words and compares.
 */
export function arrangementOf(choice: CreateChoice): ViewportArrangement {
  const [count, how] = CREATE_CHOICES[choice] as readonly string[];
  if (count === "Fit") return { count: "Fit" };
  if (count === "4") return { count: "4" };
  if (count === "2") {
    const two = TWO_ARRANGEMENTS.find((a) => a === how);
    if (two) return { count: "2", how: two };
  }
  if (count === "3") {
    const three = THREE_ARRANGEMENTS.find((a) => a === how);
    if (three) return { count: "3", how: three };
  }
  throw new Error(`the Sheet panel's "${choice}" types ${CREATE_CHOICES[choice].join(" ")}, which is no MVIEW preset`);
}

/** Which of §16.4's presets a viewport's direction is, `plan` for none, or null for a named view's own angles. */
export function viewOf(v: ViewportEntity): PresetView | "plan" | null {
  if (!v.view) return "plan";
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const hit = (Object.keys(PRESET_VIEWS) as PresetView[]).find(
    (k) => near(PRESET_VIEWS[k].azimuth, v.view!.azimuth) && near(PRESET_VIEWS[k].elevation, v.view!.elevation),
  );
  return hit ?? null;
}

/**
 * Run a command for the panel: the viewports it acts on become the selection
 * (every viewport command takes the existing selection, §4.1's noun-verb),
 * then the command runs with `answers` typed into its prompts.
 *
 * ⚠⚠ **An ACTIVATED viewport is left first.** With model space active through
 * a window (§9's MSPACE) the edit space is the MODEL, so a viewport — which
 * lives on the sheet — cannot be selected there, and VPSCALE would have run on
 * whatever model geometry was selected instead. The panel is a paper-space
 * surface, and acting from it returns to paper space, as PSPACE does.
 *
 * ⚠ Returns the gesture's outcome so a test can wait for the command to land.
 * A refused or unregistered command resolves to null rather than throwing:
 * a button must never take the panel down.
 */
export async function runForPanel(
  drawing: Drawing,
  session: CommandSession,
  commandId: string,
  answers: readonly string[],
  targets: readonly string[] | null,
): Promise<GestureOutcome | null> {
  const def = registry.get(commandId);
  if (!def) return null;
  if (drawing.activeViewport !== null) drawing.deactivateViewport();
  if (targets) drawing.setSelection(targets);
  return runGesture(session, def, answers);
}
